import express from "express";
import {
  addWatcher,
  listWatchers,
  getWatcher,
  updateWatcher,
  deleteWatcher,
  publicWatcher,
} from "../lib/watchers.js";
import { checkWatcher, checkAll } from "../pipeline/monitor.js";
import {
  MONITOR_INTERVAL_MINUTES,
  MONITOR_AUTOSTART,
  X_COOKIES_FILE,
  TIKTOK_COOKIES_FILE,
  YTDLP_COOKIES_FROM_BROWSER,
} from "../config.js";

const router = express.Router();

// Info konfigurasi untuk ditampilkan di UI (mis. peringatan cookies X belum diatur).
router.get("/config", (_req, res) => {
  res.json({
    intervalMinutes: MONITOR_INTERVAL_MINUTES,
    autostart: MONITOR_AUTOSTART,
    xCookies: Boolean(X_COOKIES_FILE || YTDLP_COOKIES_FROM_BROWSER),
    tiktokCookies: Boolean(TIKTOK_COOKIES_FILE || YTDLP_COOKIES_FROM_BROWSER),
  });
});

router.get("/", (_req, res) => {
  res.json(listWatchers().map(publicWatcher));
});

router.post("/", (req, res) => {
  try {
    const watcher = addWatcher({
      url: req.body?.url,
      label: req.body?.label,
      maxPerCheck: req.body?.maxPerCheck,
    });
    // Periksa akun baru langsung di latar belakang agar klip terbaru segera tertarik.
    checkWatcher(watcher.id).catch(() => {});
    res.status(201).json(publicWatcher(getWatcher(watcher.id)));
  } catch (err) {
    res.status(400).json({ error: String(err?.message || err) });
  }
});

router.patch("/:id", (req, res) => {
  const w = getWatcher(req.params.id);
  if (!w) return res.status(404).json({ error: "Watcher tidak ditemukan." });
  const patch = {};
  if (typeof req.body?.enabled === "boolean") patch.enabled = req.body.enabled;
  if (req.body?.label != null) patch.label = String(req.body.label).trim() || w.label;
  if (req.body?.maxPerCheck != null) {
    const n = Math.round(Number(req.body.maxPerCheck));
    if (Number.isFinite(n)) patch.maxPerCheck = Math.max(1, Math.min(20, n));
  }
  updateWatcher(w.id, patch);
  res.json(publicWatcher(getWatcher(w.id)));
});

router.delete("/:id", (req, res) => {
  deleteWatcher(req.params.id);
  res.status(204).end();
});

// Periksa satu akun sekarang juga.
router.post("/:id/check", async (req, res) => {
  const w = getWatcher(req.params.id);
  if (!w) return res.status(404).json({ error: "Watcher tidak ditemukan." });
  try {
    const result = await checkWatcher(w.id);
    res.json({ ...result, watcher: publicWatcher(getWatcher(w.id)) });
  } catch (err) {
    res.status(502).json({ error: String(err?.message || err) });
  }
});

// Periksa semua akun aktif sekarang juga.
router.post("/check-all", async (_req, res) => {
  const result = await checkAll();
  res.json({ ...result, watchers: listWatchers().map(publicWatcher) });
});

export default router;
