import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import ffmpegPath from "ffmpeg-static";
import { run } from "../lib/exec.js";
import { nvencPreset } from "./media.js";
import { getBufferDir } from "../lib/sessions.js";
import {
  CAP_FPS,
  CAP_PRESET,
  CAP_CRF,
  CAP_SEGMENT_SECONDS,
  CAP_BUFFER_SECONDS,
} from "../config.js";

/**
 * Susun argumen ffmpeg untuk perekaman layar/jendela ke segmen .ts bergulir.
 * Bila ada audioDevice (loopback dshow), audio direkam DAN dialirkan ke meter
 * ebur128 (output null) agar detektor suara bisa membaca loudness real-time.
 */
export function buildCaptureArgs({ captureMode, windowTitle, audioDevice, bufferDir }) {
  const segPattern = path.join(bufferDir, "seg_%05d.ts");
  const args = ["-hide_banner", "-loglevel", "error"];

  // Input video: layar penuh atau satu jendela (judul).
  args.push("-f", "gdigrab", "-framerate", String(CAP_FPS), "-draw_mouse", "0");
  if (captureMode === "window" && windowTitle) {
    args.push("-i", `title=${windowTitle}`);
  } else {
    args.push("-i", "desktop");
  }

  // Input audio (opsional) lewat dshow loopback.
  const hasAudio = Boolean(audioDevice);
  if (hasAudio) {
    args.push("-f", "dshow", "-i", `audio=${audioDevice}`);
  }

  // Output 1: rekaman segmen bergulir (yang nanti dipotong jadi highlight).
  args.push(
    "-map", "0:v:0",
    ...(hasAudio ? ["-map", "1:a:0"] : []),
    "-c:v", "h264_nvenc",
    "-preset", nvencPreset(CAP_PRESET),
    "-rc", "vbr",
    "-cq", String(CAP_CRF),
    "-b:v", "0",
    "-pix_fmt", "yuv420p",
    "-g", String(CAP_FPS * 2),
    ...(hasAudio ? ["-c:a", "aac", "-b:a", "128k"] : []),
    "-f", "segment",
    "-segment_time", String(CAP_SEGMENT_SECONDS),
    "-reset_timestamps", "1",
    segPattern
  );

  // Output 2: meter loudness ebur128 ke null (hanya bila ada audio). ffmpeg menulis
  // baris "M: <lufs>" ke stderr yang dibaca detektor suara.
  if (hasAudio) {
    args.push("-map", "1:a:0", "-af", "ebur128=metadata=1", "-f", "null", "-");
  }

  return args;
}

/**
 * Mulai proses perekam. Mengembalikan { child, stop }.
 * onLoudness(lufs) dipanggil tiap meter audio memancarkan nilai momentary.
 * onError(message) dipanggil bila ffmpeg gagal.
 */
export function startCapture(session, { onLoudness, onLog } = {}) {
  const bufferDir = getBufferDir(session.id);
  fs.mkdirSync(bufferDir, { recursive: true });
  // Bersihkan sisa segmen lama dari sesi sebelumnya.
  for (const f of safeReaddir(bufferDir)) {
    if (f.endsWith(".ts")) fs.rmSync(path.join(bufferDir, f), { force: true });
  }

  const args = buildCaptureArgs({
    captureMode: session.captureMode,
    windowTitle: session.windowTitle,
    audioDevice: session.audioDevice,
    bufferDir,
  });

  const child = spawn(ffmpegPath, args, { windowsHide: true });
  let stderrTail = "";

  child.stderr.on("data", (chunk) => {
    const text = chunk.toString();
    stderrTail = (stderrTail + text).slice(-4000);
    for (const line of text.split(/\r\n|\r|\n/)) {
      if (!line.trim()) continue;
      // ebur128 momentary loudness: "...  M: -22.6 S: ..."
      const m = line.match(/\bM:\s*(-?\d+(?:\.\d+)?)/);
      if (m && onLoudness) {
        const lufs = parseFloat(m[1]);
        if (Number.isFinite(lufs)) onLoudness(lufs);
      } else if (onLog) {
        onLog(line);
      }
    }
  });

  // Janitor: buang segmen lebih tua dari buffer agar disk tak penuh.
  const janitor = setInterval(() => pruneOldSegments(bufferDir), 10000);
  if (typeof janitor.unref === "function") janitor.unref();

  const result = { child, bufferDir, getStderr: () => stderrTail };
  result.stop = () =>
    new Promise((resolve) => {
      clearInterval(janitor);
      if (child.exitCode != null || child.signalCode) return resolve();
      child.once("close", () => resolve());
      // gdigrab/dshow berhenti bersih dengan SIGTERM/kill di Windows.
      try {
        child.kill();
      } catch {
        resolve();
      }
      setTimeout(resolve, 3000); // jaga-jaga bila close tak terpancar
    });

  return result;
}

/** Hapus segmen .ts yang lebih tua dari CAP_BUFFER_SECONDS (+margin). */
export function pruneOldSegments(bufferDir) {
  const cutoff = Date.now() - (CAP_BUFFER_SECONDS + 15) * 1000;
  for (const f of safeReaddir(bufferDir)) {
    if (!f.endsWith(".ts")) continue;
    const fp = path.join(bufferDir, f);
    try {
      if (fs.statSync(fp).mtimeMs < cutoff) fs.rmSync(fp, { force: true });
    } catch {
      // file mungkin sudah hilang; abaikan
    }
  }
}

/**
 * Potong highlight dari buffer: pilih segmen yang mtime-nya berada di jendela
 * [triggerMs - pre, triggerMs + post] lalu gabung (concat copy) ke file mp4.
 * Harus dipanggil SETELAH post detik berlalu agar segmen sesudah momen sudah ditulis.
 * Mengembalikan path file highlight, atau melempar bila tak ada segmen.
 */
export async function extractHighlight(session, triggerMs, preSec, postSec, outFile) {
  const bufferDir = getBufferDir(session.id);
  const segLenMs = CAP_SEGMENT_SECONDS * 1000;
  const start = triggerMs - preSec * 1000 - segLenMs;
  const end = triggerMs + postSec * 1000 + segLenMs;

  const segs = safeReaddir(bufferDir)
    .filter((f) => f.endsWith(".ts"))
    .map((f) => {
      const fp = path.join(bufferDir, f);
      let mtime = 0;
      try {
        mtime = fs.statSync(fp).mtimeMs;
      } catch {
        /* hilang */
      }
      return { f, fp, mtime };
    })
    .filter((s) => s.mtime >= start && s.mtime <= end)
    .sort((a, b) => a.f.localeCompare(b.f));

  if (!segs.length) {
    throw new Error("Tidak ada segmen rekaman pada rentang waktu momen ini (buffer kosong?).");
  }

  // Tulis daftar concat dengan path RELATIF (ffmpeg menyelesaikannya relatif ke file daftar).
  const listFile = path.join(bufferDir, `concat_${Date.now()}.txt`);
  fs.writeFileSync(listFile, segs.map((s) => `file '${s.f}'`).join("\n"));

  try {
    await run(ffmpegPath, [
      "-hide_banner",
      "-loglevel", "error",
      "-f", "concat",
      "-safe", "0",
      "-i", listFile,
      "-c", "copy",
      "-movflags", "+faststart",
      outFile,
    ]);
  } finally {
    fs.rmSync(listFile, { force: true });
  }
  return outFile;
}

function safeReaddir(dir) {
  try {
    return fs.readdirSync(dir);
  } catch {
    return [];
  }
}
