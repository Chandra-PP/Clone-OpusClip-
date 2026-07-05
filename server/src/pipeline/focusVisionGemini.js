import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { run } from "../lib/exec.js";
import { FFMPEG } from "./media.js";
import { sanitizeGoals } from "./focusAnalyzeAI.js";
import {
  GEMINI_API_KEY,
  GEMINI_MODEL,
  GEMINI_BASE_URL,
  FOCUS_VISION_FPS,
  FOCUS_VISION_MAX_FRAMES,
  FOCUS_VISION_FRAME_WIDTH,
} from "../config.js";

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** Apakah kamera presisi Gemini bisa dipakai (key tersedia). */
export function geminiConfigured() {
  return Boolean(GEMINI_API_KEY);
}

export function geminiStatus() {
  return { ok: Boolean(GEMINI_API_KEY), model: GEMINI_MODEL };
}

/**
 * Lacak posisi horizontal bola/aksi pada satu jendela klip memakai Gemini Vision.
 * Mengambil frame pada FOCUS_VISION_FPS, mengirimnya ke Gemini, dan meminta
 * posisi x (0=kiri, 1=kanan) per frame. Mengembalikan { fps, samples:[{t,x}] }
 * dengan t RELATIF terhadap awal jendela. Melempar bila gagal (pemanggil fallback).
 */
export async function trackBallPath(sourceFile, { start, end }, { onProgress } = {}) {
  if (!GEMINI_API_KEY) throw new Error("GEMINI_API_KEY belum diatur.");
  const dur = Math.max(0.5, end - start);
  // Turunkan fps bila jendela panjang agar jumlah frame ≤ batas.
  const fps = Math.min(FOCUS_VISION_FPS, FOCUS_VISION_MAX_FRAMES / dur);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "gemini-frames-"));
  try {
    // 1. Ekstrak frame mini berurutan.
    await run(FFMPEG, [
      "-y",
      "-ss", start.toFixed(3),
      "-t", dur.toFixed(3),
      "-i", sourceFile,
      "-vf", `fps=${fps},scale=${FOCUS_VISION_FRAME_WIDTH}:-2`,
      "-q:v", "5",
      path.join(tmp, "f_%04d.jpg"),
    ]);

    const files = fs
      .readdirSync(tmp)
      .filter((f) => f.endsWith(".jpg"))
      .sort();
    if (!files.length) throw new Error("Tidak ada frame terekstrak untuk dilacak.");

    onProgress?.(40);

    // 2. Susun parts: prompt + tiap frame sebagai inline image.
    const dt = 1 / fps;
    const prompt =
      `Ini ${files.length} frame BERURUTAN dari siaran sepak bola, diambil setiap ${dt.toFixed(2)} detik. ` +
      `Untuk SETIAP frame sesuai urutan, tentukan posisi HORIZONTAL BOLA sebagai angka 0.0 (paling kiri) hingga 1.0 (paling kanan). ` +
      `Jika bola tidak terlihat jelas, gunakan posisi horizontal pusat keramaian aksi/pemain. ` +
      `Balas HANYA array JSON berisi ${files.length} angka, satu per frame, sesuai urutan.`;

    const parts = [{ text: prompt }];
    for (const f of files) {
      const data = fs.readFileSync(path.join(tmp, f)).toString("base64");
      parts.push({ inline_data: { mime_type: "image/jpeg", data } });
    }

    // 3. Panggil Gemini (REST) dengan output JSON array angka.
    const url = `${GEMINI_BASE_URL}/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`;
    const body = {
      contents: [{ role: "user", parts }],
      generationConfig: {
        temperature: 0,
        responseMimeType: "application/json",
        responseSchema: { type: "ARRAY", items: { type: "NUMBER" } },
      },
    };

    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      throw new Error(`Gemini error ${res.status}: ${(await res.text().catch(() => "")).slice(0, 200)}`);
    }
    const json = await res.json();
    const text = json?.candidates?.[0]?.content?.parts?.map((p) => p.text).join("") || "";
    const nums = parseNumbers(text);
    if (!nums.length) throw new Error("Respons Gemini tidak berisi angka posisi.");

    onProgress?.(90);

    // 4. Bangun jalur {t, x}. Samakan panjang dengan jumlah frame (pad/truncate).
    const samples = files.map((_, i) => ({
      t: i * dt,
      x: clamp(Number(nums[Math.min(i, nums.length - 1)]) || 0.5, 0, 1),
    }));
    return { fps, samples };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

// ===== Analisa GOL dari VIDEO (Gemini menonton video utuh via File API) =====

const GOALS_SCHEMA = {
  type: "ARRAY",
  items: {
    type: "OBJECT",
    properties: {
      t: { type: "NUMBER" },
      team: { type: "STRING" },
      scorer: { type: "STRING" },
      description: { type: "STRING" },
    },
    required: ["t", "description"],
  },
};

function apiRoot() {
  return GEMINI_BASE_URL.replace(/\/v1beta$/, "");
}

/** Upload file video ke Gemini File API (resumable). Mengembalikan metadata file. */
async function uploadVideoFile(filePath, mimeType) {
  const bytes = fs.readFileSync(filePath);
  const key = encodeURIComponent(GEMINI_API_KEY);
  const startRes = await fetch(`${apiRoot()}/upload/v1beta/files?key=${key}`, {
    method: "POST",
    headers: {
      "X-Goog-Upload-Protocol": "resumable",
      "X-Goog-Upload-Command": "start",
      "X-Goog-Upload-Header-Content-Length": String(bytes.length),
      "X-Goog-Upload-Header-Content-Type": mimeType,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ file: { display_name: "focus-video" } }),
  });
  if (!startRes.ok) throw new Error(`Gemini upload-start ${startRes.status}: ${(await startRes.text().catch(() => "")).slice(0, 160)}`);
  const uploadUrl = startRes.headers.get("x-goog-upload-url");
  if (!uploadUrl) throw new Error("Gemini tidak memberi URL upload.");

  const upRes = await fetch(uploadUrl, {
    method: "POST",
    headers: { "Content-Length": String(bytes.length), "X-Goog-Upload-Offset": "0", "X-Goog-Upload-Command": "upload, finalize" },
    body: bytes,
  });
  if (!upRes.ok) throw new Error(`Gemini upload ${upRes.status}: ${(await upRes.text().catch(() => "")).slice(0, 160)}`);
  const data = await upRes.json();
  if (!data?.file) throw new Error("Respons upload Gemini tidak berisi file.");
  return data.file; // { name, uri, state, mimeType }
}

/** Tunggu file Gemini siap dipakai (state ACTIVE). */
async function waitFileActive(name, { timeoutMs = 240000 } = {}) {
  const key = encodeURIComponent(GEMINI_API_KEY);
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const res = await fetch(`${GEMINI_BASE_URL}/${name}?key=${key}`);
    if (!res.ok) throw new Error(`Gemini cek file ${res.status}`);
    const info = await res.json();
    if (info.state === "ACTIVE") return info;
    if (info.state === "FAILED") throw new Error("Gemini gagal memproses video.");
    await new Promise((r) => setTimeout(r, 3000));
  }
  throw new Error("Gemini timeout memproses video.");
}

async function deleteFile(name) {
  await fetch(`${GEMINI_BASE_URL}/${name}?key=${encodeURIComponent(GEMINI_API_KEY)}`, { method: "DELETE" }).catch(() => {});
}

/**
 * Gemini MENONTON video highlight (utuh) lalu mengembalikan SETIAP gol:
 * { t, team, scorer, description }. Ini menemukan semua gol jauh lebih andal
 * daripada menebak dari transkrip. Melempar bila gagal (pemanggil fallback).
 */
export async function analyzeGoalsGemini(sourceFile, duration, { videoTitle, userInstructions, onProgress } = {}) {
  if (!GEMINI_API_KEY) throw new Error("GEMINI_API_KEY belum diatur.");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "gemini-vid-"));
  const small = path.join(tmp, "small.mp4");
  try {
    // 1. Kecilkan video agar upload cepat (360p, tanpa audio, 5fps).
    await run(FFMPEG, [
      "-y", "-i", sourceFile, "-an",
      "-vf", "scale=-2:360", "-r", "5",
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "30", "-movflags", "+faststart",
      small,
    ]);
    onProgress?.(15);

    // 2. Upload + tunggu siap.
    const file = await uploadVideoFile(small, "video/mp4");
    onProgress?.(40);
    const active = await waitFileActive(file.name);
    onProgress?.(60);

    // 3. Minta daftar gol (Gemini melihat seluruh video).
    const userBlock = String(userInstructions || "").trim();
    const prompt = [
      `Kamu menonton video highlight sepak bola. Judul: ${videoTitle || "(tidak diketahui)"}.`,
      `Durasi video sekitar ${Math.round(duration)} detik.`,
      `Identifikasi SETIAP GOL yang BENAR terjadi (bola masuk ke gawang). Untuk tiap gol:`,
      `- t: detik saat bola masuk gawang (mengikuti garis waktu video).`,
      `- team: tim pencetak (tebak dari warna jersey + konteks judul) atau "".`,
      `- scorer: nama pemain bila terlihat di grafis/nama punggung, atau "".`,
      `- description: 1 kalimat proses gol + selebrasi, Bahasa Indonesia.`,
      `Abaikan peluang gagal, replay berulang, intro, statistik, dan iklan. Urutkan t menaik.`,
      userBlock
        ? `\n=== INSTRUKSI & ANALISA DARI PENGGUNA (PATUHI INI — prioritas tertinggi) ===\n${userBlock.slice(0, 4000)}\n=== AKHIR INSTRUKSI ===`
        : "",
    ].join("\n");

    const url = `${GEMINI_BASE_URL}/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`;
    const body = {
      contents: [{ role: "user", parts: [{ text: prompt }, { file_data: { mime_type: active.mimeType || "video/mp4", file_uri: active.uri } }] }],
      generationConfig: { temperature: 0, responseMimeType: "application/json", responseSchema: GOALS_SCHEMA },
    };
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error(`Gemini analisa ${res.status}: ${(await res.text().catch(() => "")).slice(0, 200)}`);
    const json = await res.json();
    const text = json?.candidates?.[0]?.content?.parts?.map((p) => p.text).join("") || "";
    onProgress?.(95);

    deleteFile(file.name);

    let arr;
    try {
      arr = JSON.parse(text);
    } catch {
      arr = [];
    }
    if (!Array.isArray(arr)) arr = arr?.goals || [];
    return sanitizeGoals(arr, duration);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** Ambil array angka dari teks model (toleran code-fence / pembungkus). */
function parseNumbers(text) {
  let t = String(text).trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) t = fence[1].trim();
  try {
    const arr = JSON.parse(t);
    if (Array.isArray(arr)) return arr.map(Number).filter((n) => Number.isFinite(n));
  } catch {
    /* coba ekstrak angka manual */
  }
  const m = t.match(/-?\d+(?:\.\d+)?/g);
  return m ? m.map(Number).filter((n) => Number.isFinite(n)) : [];
}
