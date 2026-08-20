import fs from "node:fs";
import path from "node:path";
import ffmpegPath from "ffmpeg-static";
import ffprobe from "ffprobe-static";
import { run } from "../lib/exec.js";

export const FFMPEG = ffmpegPath;
export const FFPROBE = ffprobe.path;

/**
 * Argumen encoder H.264 GPU (NVENC). `cq` adalah padanan -crf pada libx264
 * (makin kecil makin bagus, rentang wajar 19-32).
 */
export function h264Args(cq = 21) {
  return [
    "-c:v", "h264_nvenc",
    "-preset", "p4",
    "-rc", "vbr",
    "-cq", String(cq),
    "-b:v", "0",
    "-pix_fmt", "yuv420p",
  ];
}

/** Petakan nama preset x264 (ultrafast..slow) ke preset NVENC (p1..p7). */
export function nvencPreset(preset) {
  if (/^p[1-7]$/.test(preset)) return preset;
  const map = {
    ultrafast: "p1",
    superfast: "p2",
    veryfast: "p3",
    faster: "p4",
    fast: "p5",
    medium: "p6",
    slow: "p7",
  };
  return map[preset] || "p4";
}

/** Durasi media dalam detik. */
export async function getDuration(file) {
  const { stdout } = await run(FFPROBE, [
    "-v", "error",
    "-show_entries", "format=duration",
    "-of", "default=noprint_wrappers=1:nokey=1",
    file,
  ]);
  const value = parseFloat(stdout.trim());
  return Number.isNaN(value) ? null : value;
}

/** Ekstrak audio mono 16kHz (format yang dibutuhkan Whisper). */
export async function extractAudio(videoFile, dir, onProgress) {
  const audioFile = path.join(dir, "audio.wav");
  const duration = await getDuration(videoFile);
  await run(FFMPEG, [
    "-y",
    "-i", videoFile,
    "-vn",
    "-ac", "1",
    "-ar", "16000",
    audioFile,
  ], {
    onLine: (line) => {
      if (!onProgress || !duration) return;
      const m = line.match(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/);
      if (m) {
        const seconds = +m[1] * 3600 + +m[2] * 60 + +m[3];
        onProgress(Math.min(99, (seconds / duration) * 100));
      }
    },
  });
  return audioFile;
}

/** Ambil satu frame sebagai thumbnail JPG. */
export async function makeThumbnail(videoFile, outFile, atSecond = 1) {
  await run(FFMPEG, [
    "-y",
    "-ss", String(Math.max(0, atSecond)),
    "-i", videoFile,
    "-frames:v", "1",
    "-vf", "scale=640:-2",
    "-q:v", "4",
    outFile,
  ]);
  return outFile;
}

/** Pecah judul jadi maksimal `maxLines` baris (KAPITAL), tiap baris ~`maxChars` huruf. */
function wrapTitle(title, maxChars = 16, maxLines = 3) {
  const words = String(title || "").toUpperCase().replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const lines = [];
  let cur = "";
  for (const w of words) {
    const candidate = cur ? `${cur} ${w}` : w;
    if (candidate.length <= maxChars || !cur) {
      cur = candidate.length > maxChars && !cur ? w.slice(0, maxChars) : candidate;
    } else {
      lines.push(cur);
      cur = w;
      if (lines.length >= maxLines) {
        cur = "";
        break;
      }
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  // Bila masih ada sisa kata (judul kepanjangan), beri elipsis pada baris terakhir.
  const used = lines.join(" ").split(" ").length;
  if (used < words.length && lines.length) {
    lines[lines.length - 1] = `${lines[lines.length - 1]}…`;
  }
  return lines.slice(0, maxLines);
}

/**
 * Thumbnail 9:16 berjudul: ambil frame BERSIH (tanpa caption) dari video sumber,
 * reframe ke 1080x1920 lalu kecilkan, dan bakar judul sebagai banner atas yang
 * eye-catching (font tebal, warna terang, outline + bayangan).
 *
 * Dijalankan dengan cwd=`dir` agar fontfile & textfile cukup pakai nama file
 * (path absolut Windows bermasalah di string filter ffmpeg). `fontName` adalah
 * nama file font yang sudah disalin ke `dir` oleh pemanggil.
 *
 * Mengembalikan path absolut thumbnail.
 */
export async function makeTitledThumbnail({ sourceFile, dir, outName, title, atSecond, fontName, accent = "FFD400" }) {
  const lines = wrapTitle(title);
  const base = outName.replace(/\.[^.]+$/, "");
  const lineFiles = lines.map((_, i) => `${base}-t${i}.txt`);
  lines.forEach((line, i) => fs.writeFileSync(path.join(dir, lineFiles[i]), line, "utf8"));

  const FS = 54;
  const LINE_H = 70;
  const PAD_Y = 26;
  const TOP = 52;
  const cardH = lines.length * LINE_H + PAD_Y * 2;
  const hex = /^[0-9a-fA-F]{6}$/.test(accent) ? accent : "FFD400";

  const vf = [
    "scale=720:1280:force_original_aspect_ratio=increase",
    "crop=720:1280",
    `drawbox=x=0:y=${TOP}:w=720:h=${cardH}:color=black@0.5:t=fill`,
    ...lines.map(
      (_, i) =>
        `drawtext=fontfile=${fontName}:textfile=${lineFiles[i]}:` +
        `fontcolor=0x${hex}:fontsize=${FS}:borderw=6:bordercolor=black:` +
        `shadowx=2:shadowy=2:shadowcolor=black@0.7:` +
        `x=(w-text_w)/2:y=${TOP + PAD_Y + i * LINE_H}`
    ),
  ].join(",");

  try {
    await run(FFMPEG, [
      "-y",
      "-ss", String(Math.max(0, atSecond)),
      "-i", sourceFile,
      "-frames:v", "1",
      "-vf", vf,
      "-q:v", "3",
      outName,
    ], { cwd: dir });
  } finally {
    for (const f of lineFiles) fs.rmSync(path.join(dir, f), { force: true });
  }
  return path.join(dir, outName);
}

/**
 * Bangun potongan filter ffmpeg untuk MEMBAKAR judul ke VIDEO (banner atas) yang
 * hanya tampil pada `showSeconds` detik pertama — dipakai sebagai hook agar judul
 * ikut terlihat saat video diputar/diunduh, bukan cuma di thumbnail.
 *
 * Menulis file teks per-baris ke `dir` (dibersihkan lewat `cleanup()`), lalu
 * mengembalikan { vf, cleanup }. `vf` siap disambung ke rantai -vf render
 * (cwd harus = `dir`, dan font `fontName` sudah ada di `dir`).
 */
export function buildTitleOverlay({ title, dir, baseName, fontName, accent = "FFD400", showSeconds = 3.5, width = 1080 }) {
  const lines = wrapTitle(title);
  if (!lines.length || !fontName) return { vf: "", cleanup: () => {} };

  const files = lines.map((_, i) => `${baseName}-ovl${i}.txt`);
  lines.forEach((line, i) => fs.writeFileSync(path.join(dir, files[i]), line, "utf8"));

  const FS = Math.round(width / 13.5); // ~80px pada lebar 1080
  const LINE_H = Math.round(FS * 1.3);
  const PAD_Y = Math.round(FS * 0.45);
  const TOP = Math.round(width * 0.085);
  const cardH = lines.length * LINE_H + PAD_Y * 2;
  const hex = /^[0-9a-fA-F]{6}$/.test(accent) ? accent : "FFD400";
  const en = `enable='between(t,0,${showSeconds})'`;

  const parts = [
    `drawbox=x=0:y=${TOP}:w=${width}:h=${cardH}:color=black@0.5:t=fill:${en}`,
    ...lines.map(
      (_, i) =>
        `drawtext=fontfile=${fontName}:textfile=${files[i]}:` +
        `fontcolor=0x${hex}:fontsize=${FS}:borderw=8:bordercolor=black:` +
        `shadowx=3:shadowy=3:shadowcolor=black@0.7:` +
        `x=(w-text_w)/2:y=${TOP + PAD_Y + i * LINE_H}:${en}`
    ),
  ];

  return {
    vf: parts.join(","),
    cleanup: () => files.forEach((f) => fs.rmSync(path.join(dir, f), { force: true })),
  };
}
