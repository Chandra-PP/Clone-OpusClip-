import { spawn } from "node:child_process";
import { run } from "../lib/exec.js";
import { FFMPEG, FFPROBE, makeThumbnail } from "./media.js";
import {
  FOCUS_ANALYZE_FPS,
  FOCUS_ANALYZE_WIDTH,
  FOCUS_ANALYZE_HEIGHT,
  FOCUS_SMOOTH_SECONDS,
  FOCUS_MAX_PAN_PER_SECOND,
} from "../config.js";

// Kanvas keluaran vertikal 9:16 (sama dengan render klip lainnya).
const OUT_W = 1080;
const OUT_H = 1920;
const TARGET_AR = 9 / 16; // lebar / tinggi
const MAX_KEYFRAMES = 140; // batas titik pada ekspresi pan (lebih banyak = pan lebih halus)

const even = (n) => Math.max(2, Math.round(n / 2) * 2);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** Dimensi (lebar x tinggi) stream video pertama. */
export async function getVideoSize(file) {
  const { stdout } = await run(FFPROBE, [
    "-v", "error",
    "-select_streams", "v:0",
    "-show_entries", "stream=width,height",
    "-of", "csv=s=x:p=0",
    file,
  ]);
  const [w, h] = stdout.trim().split("x").map((n) => parseInt(n, 10));
  return { width: w || 0, height: h || 0 };
}

/**
 * Pass analisis gerakan: ffmpeg mengecilkan video jadi frame grayscale mini lalu
 * mengalirkannya sebagai rawvideo ke stdout. Untuk tiap pasang frame berurutan kita
 * hitung selisih per kolom → pusat-massa gerakan (x ternormalisasi 0..1) dan energi
 * total. Di dekat gol, bola + pemain yang mencetak mendominasi gerakan, jadi pusat
 * ini "mengikuti aksi" tanpa perlu model deteksi objek.
 *
 * Mengembalikan { samples: [{ t, x, energy }], peakT, fps }.
 * Antarmuka ini sengaja dibuat agar kelak bisa diganti detektor bola/pemain (mis. YOLO)
 * yang mengembalikan bentuk data sama.
 */
export function analyzeActionPath(file, { onProgress } = {}) {
  const fps = FOCUS_ANALYZE_FPS;
  const W = FOCUS_ANALYZE_WIDTH;
  const H = FOCUS_ANALYZE_HEIGHT;
  const frameSize = W * H;

  return new Promise((resolve, reject) => {
    const args = [
      "-hide_banner",
      "-i", file,
      "-an",
      "-vf", `fps=${fps},scale=${W}:${H},format=gray`,
      "-f", "rawvideo",
      "-",
    ];
    const child = spawn(FFMPEG, args, { windowsHide: true });

    let pending = Buffer.alloc(0);
    let prev = null;
    let index = 0;
    const samples = [];
    let stderrTail = "";

    const handleFrame = (frame) => {
      const t = index / fps;
      if (!prev) {
        samples.push({ t, x: 0.5, energy: 0 });
      } else {
        // Selisih absolut per kolom (jumlah seluruh baris).
        const col = new Float64Array(W);
        let energy = 0;
        for (let p = 0; p < frameSize; p++) {
          const d = Math.abs(frame[p] - prev[p]);
          if (d > 12) {
            // ambang kecil untuk membuang noise kompresi
            col[p % W] += d;
            energy += d;
          }
        }
        let num = 0;
        let den = 0;
        for (let c = 0; c < W; c++) {
          num += c * col[c];
          den += col[c];
        }
        const x = den > 0 ? num / (den * (W - 1)) : samples[samples.length - 1].x;
        samples.push({ t, x: clamp(x, 0, 1), energy });
      }
      prev = frame;
      index++;
    };

    child.stdout.on("data", (chunk) => {
      pending = pending.length ? Buffer.concat([pending, chunk]) : chunk;
      while (pending.length >= frameSize) {
        handleFrame(pending.subarray(0, frameSize));
        pending = pending.subarray(frameSize);
      }
    });
    child.stderr.on("data", (d) => {
      const text = d.toString();
      stderrTail = (stderrTail + text).slice(-2000);
      const m = text.match(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/);
      if (m && onProgress) onProgress(+m[1] * 3600 + +m[2] * 60 + +m[3]);
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code && code !== 0 && samples.length === 0) {
        return reject(new Error(`Analisis gerakan gagal (kode ${code}). ${stderrTail.slice(-300)}`));
      }
      // Cari momen energi gerakan tertinggi (kandidat "gol / momen heboh").
      let peakT = 0;
      let peakE = -1;
      for (const s of samples) {
        if (s.energy > peakE) {
          peakE = s.energy;
          peakT = s.t;
        }
      }
      resolve({ samples, peakT, fps });
    });
  });
}

/**
 * Cari beberapa momen puncak (kandidat gol / momen heboh) dari kurva energi gerakan.
 * Energi dihaluskan, lalu kita ambil maksimum lokal terkuat yang saling berjarak
 * minimal `minGapSeconds` detik (agar satu gol + selebrasi/replay tidak terhitung ganda).
 * Mengembalikan array waktu (detik) terurut menaik.
 */
export function findPeaks(samples, fps, { maxPeaks = 6, minGapSeconds = 35 } = {}) {
  if (samples.length < 3) return samples.length ? [samples[0].t] : [];
  const win = Math.max(1, Math.round(fps)); // haluskan ~1 detik
  const energy = samples.map((_, i) => {
    let sum = 0;
    let n = 0;
    for (let j = i - win; j <= i + win; j++) {
      if (j >= 0 && j < samples.length) {
        sum += samples[j].energy;
        n++;
      }
    }
    return sum / n;
  });
  const max = Math.max(...energy, 1);
  const mean = energy.reduce((a, b) => a + b, 0) / energy.length;
  // Ambang lunak: cukup di atas rata-rata. Ini menjaga gol yang energinya lebih kecil
  // tetap terdeteksi meski ada satu gol yang jauh lebih heboh.
  const threshold = Math.max(mean * 1.1, max * 0.2);
  const half = Math.max(1, Math.round(fps * 2)); // maksimum lokal dalam jendela ±2 detik

  const cands = [];
  for (let i = 0; i < energy.length; i++) {
    if (energy[i] < threshold) continue;
    let isMax = true;
    for (let j = Math.max(0, i - half); j <= Math.min(energy.length - 1, i + half); j++) {
      if (energy[j] > energy[i]) {
        isMax = false;
        break;
      }
    }
    if (isMax) cands.push({ t: samples[i].t, e: energy[i] });
  }
  cands.sort((a, b) => b.e - a.e);
  const picked = [];
  for (const c of cands) {
    if (picked.length >= maxPeaks) break;
    if (picked.every((p) => Math.abs(p.t - c.t) >= minGapSeconds)) picked.push(c);
  }
  picked.sort((a, b) => a.t - b.t);
  return picked.map((p) => p.t);
}

/** Rata-rata bergerak sederhana dengan jendela ±win. */
function movingAverage(arr, win) {
  const out = new Array(arr.length);
  for (let i = 0; i < arr.length; i++) {
    let sum = 0;
    let n = 0;
    for (let j = i - win; j <= i + win; j++) {
      if (j >= 0 && j < arr.length) {
        sum += arr[j];
        n++;
      }
    }
    out[i] = sum / n;
  }
  return out;
}

/**
 * Haluskan jalur x agar gerak kamera mulus TAPI tetap responsif mengikuti bola.
 * Memakai dua kali rata-rata bergerak TERPUSAT (centered) — filter ini tidak punya
 * phase-lag, jadi kamera tidak "telat" mengejar bola (berbeda dari filter kausal).
 * Sebuah pengaman kecepatan yang longgar dipasang terakhir hanya untuk meredam
 * lonjakan ekstrem dari noise, bukan untuk memperlambat pengikutan normal.
 */
export function smoothPath(samples, fps) {
  if (!samples.length) return [];
  const win1 = Math.max(1, Math.round(FOCUS_SMOOTH_SECONDS * fps));
  const win2 = Math.max(1, Math.round(FOCUS_SMOOTH_SECONDS * fps * 0.4));
  let x = movingAverage(samples.map((s) => s.x), win1);
  x = movingAverage(x, win2); // membulatkan sudut, tetap terpusat (tanpa lag)

  // Pengaman kecepatan longgar (fraksi lebar/frame) — jarang aktif kecuali ada lonjakan.
  const maxStep = FOCUS_MAX_PAN_PER_SECOND / fps;
  for (let i = 1; i < x.length; i++) {
    const dx = x[i] - x[i - 1];
    if (dx > maxStep) x[i] = x[i - 1] + maxStep;
    else if (dx < -maxStep) x[i] = x[i - 1] - maxStep;
  }
  return samples.map((s, i) => ({ t: s.t, x: x[i] }));
}

/** Kurangi jumlah titik agar ekspresi filter tetap pendek. */
function resample(path, max = MAX_KEYFRAMES) {
  if (path.length <= max) return path;
  const stride = Math.ceil(path.length / max);
  const out = [];
  for (let i = 0; i < path.length; i += stride) out.push(path[i]);
  if (out[out.length - 1] !== path[path.length - 1]) out.push(path[path.length - 1]);
  return out;
}

/**
 * Bangun ekspresi ffmpeg untuk pusat crop (piecewise-linear terhadap t),
 * lalu kunci ke rentang valid. `path` berisi {t, x} dengan t RELATIF ke awal klip.
 */
function buildPanExpr(path, inW, cropW) {
  const kf = resample(path).map((p) => ({ t: p.t, cx: clamp(p.x, 0, 1) * inW }));
  if (kf.length === 1) {
    return String(clamp(kf[0].cx - cropW / 2, 0, inW - cropW).toFixed(1));
  }
  // Bentuk ADITIF (bukan if bersarang): jumlah segmen yang hanya aktif pada rentang
  // waktunya (gte*lt = half-open). Ini menghindari batas kedalaman rekursi parser
  // ekspresi ffmpeg, sehingga jumlah keyframe boleh banyak → pan lebih halus.
  const terms = [];
  // Sebelum titik pertama: tahan di nilai pertama.
  terms.push(`lt(t,${kf[0].t.toFixed(3)})*${kf[0].cx.toFixed(1)}`);
  for (let k = 0; k < kf.length - 1; k++) {
    const t0 = kf[k].t.toFixed(3);
    const t1 = kf[k + 1].t.toFixed(3);
    const x0 = kf[k].cx;
    const slope = (kf[k + 1].cx - x0) / Math.max(0.001, kf[k + 1].t - kf[k].t);
    terms.push(`gte(t,${t0})*lt(t,${t1})*(${x0.toFixed(1)}+(${slope.toFixed(2)})*(t-${t0}))`);
  }
  // Pada/sesudah titik terakhir: tahan di nilai terakhir.
  const last = kf[kf.length - 1];
  terms.push(`gte(t,${last.t.toFixed(3)})*${last.cx.toFixed(1)}`);
  // crop x = pusat - setengah lebar, dikunci ke [0, inW-cropW].
  return `clip((${terms.join("+")})-${(cropW / 2).toFixed(1)},0,${(inW - cropW).toFixed(1)})`;
}

/**
 * Render satu klip fokus 9:16 yang mengikuti aksi.
 * - `zoom` 1 = lebar (ikuti permainan); >1 = lebih dekat ke pemain.
 * - `follow` false = crop tengah statis (tanpa pan).
 * `path` adalah jalur tersmooth (t relatif ke awal klip).
 */
export async function renderFocusClip({
  sourceFile,
  outFile,
  thumbFile,
  inW,
  inH,
  path,
  peakRelT = 0,
  start,
  duration,
  zoom = 1.15,
  follow = true,
  onProgress,
}) {
  const z = clamp(zoom, 1, 2);
  // Tinggi crop mengecil saat zoom; lebar mengikuti rasio 9:16.
  let cropH = even(clamp(inH / z, 16, inH));
  let cropW = even(cropH * TARGET_AR);
  if (cropW > inW) {
    // Sumber tidak cukup lebar (mis. sudah portrait) → kunci ke lebar sumber.
    cropW = Math.floor(inW / 2) * 2; // genap, ≤ lebar sumber
    cropH = even(clamp(cropW / TARGET_AR, 16, inH));
  }
  const y = Math.max(0, Math.floor((inH - cropH) / 2 / 2) * 2);

  const xExpr =
    follow && path.length > 1
      ? buildPanExpr(path, inW, cropW)
      : ((inW - cropW) / 2).toFixed(1);

  const vf =
    `crop=${cropW}:${cropH}:'${xExpr}':${y},` +
    `scale=${OUT_W}:${OUT_H}:flags=bicubic,setsar=1,format=yuv420p`;

  await run(FFMPEG, [
    "-y",
    "-ss", start.toFixed(3),
    "-t", duration.toFixed(3),
    "-i", sourceFile,
    "-vf", vf,
    "-c:v", "libx264",
    "-preset", "veryfast",
    "-crf", "21",
    "-c:a", "aac",
    "-b:a", "128k",
    "-movflags", "+faststart",
    outFile,
  ], {
    onLine: (line) => {
      if (!onProgress) return;
      const m = line.match(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/);
      if (m) {
        const seconds = +m[1] * 3600 + +m[2] * 60 + +m[3];
        onProgress(Math.min(99, (seconds / duration) * 100));
      }
    },
  });

  await makeThumbnail(outFile, thumbFile, clamp(peakRelT, 0.5, Math.max(0.5, duration - 0.5)));
  return { cropW, cropH };
}
