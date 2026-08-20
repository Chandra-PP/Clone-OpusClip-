import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { run } from "../lib/exec.js";
import { WHISPER_MODEL, WHISPER_LANGUAGE } from "../config.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TRANSCRIBE_PY = path.join(__dirname, "..", "scripts", "transcribe.py");

let cachedPython = null;

/**
 * Cari interpreter Python yang punya faster-whisper.
 * Hanya hasil sukses yang di-cache: import perdana faster_whisper bisa lambat
 * (kompilasi bytecode + load DLL), jadi kegagalan dicek ulang di panggilan berikutnya.
 */
export async function findPython() {
  if (cachedPython) return cachedPython;
  const candidates = [
    process.env.PYTHON_PATH,
    "python",
    "python3",
    "py",
    path.join(os.homedir(), "AppData", "Local", "Programs", "Python", "Python313", "python.exe"),
    path.join(os.homedir(), "AppData", "Local", "Programs", "Python", "Python312", "python.exe"),
    path.join(os.homedir(), "AppData", "Local", "Programs", "Python", "Python311", "python.exe"),
  ].filter(Boolean);

  for (const candidate of candidates) {
    try {
      await run(candidate, ["-c", "import faster_whisper"], { timeoutMs: 120000 });
      cachedPython = candidate;
      return candidate;
    } catch {
      // lanjut ke kandidat berikutnya
    }
  }
  return null;
}

export async function whisperStatus() {
  const python = await findPython();
  return { ok: Boolean(python), python, model: WHISPER_MODEL };
}

/**
 * Transkripsi audio → { language, segments: [{start, end, text, words[]}] }.
 * onProgress menerima 0-100 berdasarkan posisi detik / durasi total.
 */
export async function transcribe(audioFile, durationSeconds, onProgress) {
  const python = await findPython();
  if (!python) {
    throw new Error(
      "Whisper lokal belum siap. Install Python lalu jalankan: " +
      "pip install faster-whisper nvidia-cublas-cu12 nvidia-cudnn-cu12 " +
      "(atau set PYTHON_PATH di server/.env ke python.exe yang sudah punya faster-whisper). " +
      "Butuh GPU NVIDIA (CUDA)."
    );
  }

  const { stdout } = await run(python, [TRANSCRIBE_PY, audioFile, WHISPER_MODEL, WHISPER_LANGUAGE], {
    env: { PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8" },
    onLine: (line, stream) => {
      if (stream !== "stderr" || !onProgress || !durationSeconds) return;
      const m = line.match(/^PROGRESS\s+([\d.]+)/);
      if (m) onProgress(Math.min(99, (parseFloat(m[1]) / durationSeconds) * 100));
    },
  });

  const transcript = JSON.parse(stdout);
  if (!transcript.segments?.length) {
    throw new Error("Transkripsi kosong - video mungkin tidak mengandung ucapan.");
  }
  return transcript;
}
