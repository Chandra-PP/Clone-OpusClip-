import express from "express";
import {
  createSession,
  getSession,
  listSessions,
  updateSession,
  deleteSession,
} from "../lib/sessions.js";
import {
  startSession,
  stopSession,
  triggerNow,
  isRunning,
} from "../pipeline/matchMonitor.js";
import { ocrAvailable } from "../pipeline/detectors/ocr.js";
import { listDshowAudioDevices } from "../pipeline/devices.js";
import {
  CAP_AUDIO_DEVICE,
  CLIP_PRE_SECONDS,
  CLIP_POST_SECONDS,
  SCORE_API_KEY,
} from "../config.js";

const router = express.Router();

// Kapabilitas + default untuk UI (perangkat audio, OCR siap?, API siap?).
router.get("/capabilities", async (_req, res) => {
  const [ocr, audioDevices] = await Promise.all([ocrAvailable(), listDshowAudioDevices()]);
  res.json({
    ocrAvailable: ocr,
    apiConfigured: Boolean(SCORE_API_KEY),
    audioDevices,
    defaultAudioDevice: CAP_AUDIO_DEVICE || null,
    defaultPre: CLIP_PRE_SECONDS,
    defaultPost: CLIP_POST_SECONDS,
  });
});

router.get("/", (_req, res) => {
  res.json(listSessions().map((s) => ({ ...s, isRunning: isRunning(s.id) })));
});

router.get("/:id", (req, res) => {
  const s = getSession(req.params.id);
  if (!s) return res.status(404).json({ error: "Sesi tidak ditemukan." });
  res.json({ ...s, isRunning: isRunning(s.id) });
});

router.post("/", (req, res) => {
  const b = req.body || {};
  if (b.captureMode === "window" && !String(b.windowTitle || "").trim()) {
    return res.status(400).json({ error: "Mode 'jendela' butuh judul jendela aplikasi pemutar." });
  }
  if (!b.detectors?.audio && !b.detectors?.ocr && !b.detectors?.api) {
    return res.status(400).json({ error: "Pilih minimal satu metode deteksi (suara/OCR/API)." });
  }
  const session = createSession(b);
  let startInfo = {};
  if (b.start !== false) {
    try {
      startInfo = startSession(session.id);
    } catch (err) {
      return res.status(500).json({ error: String(err?.message || err) });
    }
  }
  res.status(201).json({ ...getSession(session.id), isRunning: isRunning(session.id), ...startInfo });
});

router.post("/:id/start", (req, res) => {
  const s = getSession(req.params.id);
  if (!s) return res.status(404).json({ error: "Sesi tidak ditemukan." });
  try {
    const info = startSession(s.id);
    res.json({ ...getSession(s.id), isRunning: isRunning(s.id), ...info });
  } catch (err) {
    res.status(500).json({ error: String(err?.message || err) });
  }
});

router.post("/:id/stop", async (req, res) => {
  const s = getSession(req.params.id);
  if (!s) return res.status(404).json({ error: "Sesi tidak ditemukan." });
  await stopSession(s.id);
  res.json({ ...getSession(s.id), isRunning: false });
});

// Pemicu manual untuk menguji rantai potong→proses tanpa menunggu gol.
router.post("/:id/test-trigger", (req, res) => {
  try {
    const r = triggerNow(req.params.id);
    res.json(r);
  } catch (err) {
    res.status(400).json({ error: String(err?.message || err) });
  }
});

router.delete("/:id", async (req, res) => {
  if (isRunning(req.params.id)) await stopSession(req.params.id);
  deleteSession(req.params.id);
  res.status(204).end();
});

export default router;
