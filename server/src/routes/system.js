import express from "express";
import fs from "node:fs";
import ffmpegPath from "ffmpeg-static";
import { whisperStatus } from "../pipeline/transcribe.js";
import { analysisStatus } from "../pipeline/analyze.js";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const router = express.Router();

function ytdlpStatus() {
  try {
    const { YOUTUBE_DL_PATH } = require("youtube-dl-exec/src/constants.js");
    return { ok: fs.existsSync(YOUTUBE_DL_PATH), path: YOUTUBE_DL_PATH };
  } catch {
    // fallback: anggap tersedia jika modul terpasang
    try {
      require.resolve("youtube-dl-exec");
      return { ok: true, path: null };
    } catch {
      return { ok: false, path: null };
    }
  }
}

router.get("/", async (_req, res) => {
  const whisper = await whisperStatus();
  const ai = analysisStatus();
  res.json({
    ffmpeg: { ok: Boolean(ffmpegPath) && fs.existsSync(ffmpegPath), path: ffmpegPath },
    ytdlp: ytdlpStatus(),
    whisper,
    ai,
    claude: ai.claude, // kompatibilitas mundur
  });
});

export default router;
