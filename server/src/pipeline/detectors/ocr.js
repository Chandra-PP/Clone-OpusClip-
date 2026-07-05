import fs from "node:fs";
import path from "node:path";
import ffmpegPath from "ffmpeg-static";
import { run, canRun } from "../../lib/exec.js";
import { getBufferDir } from "../../lib/sessions.js";
import {
  CAP_FPS,
  OCR_POLL_SECONDS,
  TESSERACT_PATH,
} from "../../config.js";

/** Apakah tesseract tersedia di PATH (atau TESSERACT_PATH)? */
export function ocrAvailable() {
  return canRun(TESSERACT_PATH, ["--version"]);
}

/**
 * Detektor perubahan skor lewat OCR papan skor di layar.
 *
 * Tiap OCR_POLL_SECONDS: tangkap satu frame region papan skor (gdigrab dengan
 * offset+ukuran), OCR angkanya dengan tesseract (whitelist digit), lalu picu
 * bila TOTAL gol bertambah dibanding pembacaan stabil sebelumnya.
 *
 * region: { x, y, w, h }. onTrigger({reason:'ocr', detail}).
 */
export function createOcrDetector(session, { region, onTrigger, onError }) {
  if (!region || !region.w || !region.h) {
    return { start() {}, stop() {}, enabled: false, reason: "Region papan skor belum diatur" };
  }

  const framePath = path.join(getBufferDir(session.id), "_ocr_frame.png");
  let timer = null;
  let stopped = false;
  let lastTotal = null; // total gol terakhir yang terbaca
  let lastScore = null; // "a-b" untuk detail

  async function tick() {
    try {
      await grabFrame(session, region, framePath);
      const score = await ocrScore(framePath);
      if (score) {
        const total = score[0] + score[1];
        if (lastTotal != null && total > lastTotal) {
          onTrigger?.({
            reason: "ocr",
            detail: `Papan skor berubah ${lastScore} → ${score[0]}-${score[1]}`,
          });
        }
        lastTotal = total;
        lastScore = `${score[0]}-${score[1]}`;
      }
    } catch (err) {
      onError?.(String(err?.message || err));
    } finally {
      if (!stopped) timer = setTimeout(tick, OCR_POLL_SECONDS * 1000);
    }
  }

  return {
    enabled: true,
    start() {
      stopped = false;
      tick();
    },
    stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      fs.rmSync(framePath, { force: true });
    },
  };
}

/** Tangkap satu frame region tertentu dari layar ke PNG. */
async function grabFrame(session, region, outPath) {
  const args = [
    "-hide_banner",
    "-loglevel", "error",
    "-f", "gdigrab",
    "-framerate", String(Math.min(CAP_FPS, 5)),
    "-offset_x", String(region.x | 0),
    "-offset_y", String(region.y | 0),
    "-video_size", `${region.w | 0}x${region.h | 0}`,
    "-i", session.captureMode === "window" && session.windowTitle
      ? `title=${session.windowTitle}`
      : "desktop",
    "-frames:v", "1",
    "-y",
    outPath,
  ];
  await run(ffmpegPath, args, { timeoutMs: 15000 });
}

/** OCR angka skor dari PNG. Mengembalikan [a, b] atau null. */
async function ocrScore(framePath) {
  const { stdout } = await run(
    TESSERACT_PATH,
    [framePath, "stdout", "--psm", "7", "-c", "tessedit_char_whitelist=0123456789-:"],
    { timeoutMs: 15000 }
  );
  // Cari pola "a - b" / "a:b" / "a b" pada hasil OCR.
  const m = stdout.replace(/\s+/g, " ").match(/(\d{1,2})\s*[-:]?\s*(\d{1,2})/);
  if (!m) return null;
  return [parseInt(m[1], 10), parseInt(m[2], 10)];
}
