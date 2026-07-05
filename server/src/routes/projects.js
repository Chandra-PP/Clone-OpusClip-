import fs from "node:fs";
import path from "node:path";
import express from "express";
import multer from "multer";
import {
  createProject,
  getProject,
  listProjects,
  deleteProject,
  getProjectDir,
  updateProject,
} from "../lib/store.js";
import { enqueue } from "../pipeline/run.js";
import { UPLOADS_DIR, REELS_MAX_CLIPS, FOCUS_DEFAULT_ZOOM } from "../config.js";

const router = express.Router();
const upload = multer({
  dest: UPLOADS_DIR,
  limits: { fileSize: 4 * 1024 * 1024 * 1024 }, // 4 GB
});

/** Normalisasi pilihan lokal viral dari body. null = ikut default VIRAL_LOCALE. */
function parseViralLocale(body) {
  const v = String(body?.viralLocale || "").trim().toLowerCase();
  return v === "id" || v === "global" ? v : null;
}

router.get("/", (_req, res) => {
  res.json(listProjects());
});

router.post("/", (req, res) => {
  const url = String(req.body?.url || "").trim();
  if (!/^https?:\/\//i.test(url)) {
    return res.status(400).json({ error: "URL tidak valid. Tempel link YouTube atau Twitch." });
  }
  const customPrompt = String(req.body?.customPrompt || "").trim().slice(0, 8000) || null;
  const viralLocale = parseViralLocale(req.body);
  const project = createProject({ sourceType: "url", sourceUrl: url, customPrompt, viralLocale });
  enqueue(project.id);
  res.status(201).json(project);
});

router.post("/live", (req, res) => {
  const url = String(req.body?.url || "").trim();
  if (!/^https?:\/\//i.test(url)) {
    return res.status(400).json({ error: "URL tidak valid. Tempel link livestream YouTube atau Twitch." });
  }
  const minutes = Number(req.body?.minutes);
  if (!Number.isFinite(minutes) || minutes < 1 || minutes > 30) {
    return res.status(400).json({ error: "Durasi rekam harus antara 1 dan 30 menit." });
  }
  const project = createProject({
    sourceType: "live",
    sourceUrl: url,
    captureSeconds: Math.round(minutes * 60),
  });
  enqueue(project.id);
  res.status(201).json(project);
});

router.post("/upload", upload.single("video"), (req, res) => {
  if (!req.file) return res.status(400).json({ error: "Tidak ada file video yang diunggah." });
  const customPrompt = String(req.body?.customPrompt || "").trim().slice(0, 8000) || null;
  const viralLocale = parseViralLocale(req.body);
  const project = createProject({
    sourceType: "upload",
    sourceFile: req.file.originalname,
    title: path.parse(req.file.originalname).name,
    customPrompt,
    viralLocale,
  });
  // pindahkan file upload ke folder project sebagai source.mp4
  const dest = path.join(getProjectDir(project.id), "source.mp4");
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.renameSync(req.file.path, dest);
  enqueue(project.id);
  res.status(201).json(project);
});

// Mode "Split → Portrait": upload video landscape (+ gambar background opsional),
// bagi menjadi N klip berurutan, render tiap klip ke 9:16 dengan background blur/gambar.
router.post(
  "/split",
  upload.fields([
    { name: "video", maxCount: 1 },
    { name: "background", maxCount: 1 },
    { name: "logo", maxCount: 1 },
  ]),
  (req, res) => {
    const videoFile = req.files?.video?.[0];
    const bgImageFile = req.files?.background?.[0];
    const logoFile = req.files?.logo?.[0];

    const cleanup = () => {
      for (const f of [videoFile, bgImageFile, logoFile]) {
        if (f?.path) fs.rmSync(f.path, { force: true });
      }
    };

    if (!videoFile) {
      cleanup();
      return res.status(400).json({ error: "Tidak ada file video yang diunggah." });
    }

    const clipCount = Math.round(Number(req.body?.clipCount));
    if (!Number.isFinite(clipCount) || clipCount < 2 || clipCount > REELS_MAX_CLIPS) {
      cleanup();
      return res
        .status(400)
        .json({ error: `Jumlah klip harus antara 2 dan ${REELS_MAX_CLIPS}.` });
    }

    const captions = String(req.body?.captions) === "true";
    const bgMode = bgImageFile ? "image" : "blur";

    const badgeTitle = String(req.body?.badgeTitle || "").trim() || null;
    const watermarkText = String(req.body?.watermarkText || "").trim() || null;
    const partBadge = String(req.body?.partBadge) === "true";
    let partStart = Math.round(Number(req.body?.partStart));
    if (!Number.isFinite(partStart) || partStart < 1) partStart = 1;

    const project = createProject({
      sourceType: "upload",
      mode: "split",
      clipCount,
      captions,
      bgMode,
      badgeTitle,
      watermarkText,
      partBadge,
      partStart,
      sourceFile: videoFile.originalname,
      title: path.parse(videoFile.originalname).name,
    });

    const dir = getProjectDir(project.id);
    fs.mkdirSync(dir, { recursive: true });
    fs.renameSync(videoFile.path, path.join(dir, "source.mp4"));

    const patch = {};
    if (bgImageFile) {
      const ext = (path.extname(bgImageFile.originalname) || ".jpg").toLowerCase();
      const bgName = `bg${ext}`;
      fs.renameSync(bgImageFile.path, path.join(dir, bgName));
      patch.bgImage = bgName;
    }
    if (logoFile) {
      const ext = (path.extname(logoFile.originalname) || ".png").toLowerCase();
      const logoName = `logo${ext}`;
      fs.renameSync(logoFile.path, path.join(dir, logoName));
      patch.watermarkLogo = logoName;
    }
    if (Object.keys(patch).length) updateProject(project.id, patch);

    enqueue(project.id);
    res.status(201).json(project);
  }
);

// Mode "Klip Highlight Fokus": ambil sebuah highlight (upload ATAU link) lalu render
// klip 9:16 yang OTOMATIS mengikuti aksi (bola + pemain yang mencetak gol).
router.post("/focus", upload.single("video"), (req, res) => {
  const file = req.file;
  const url = String(req.body?.url || "").trim();

  if (!file && !/^https?:\/\//i.test(url)) {
    if (file?.path) fs.rmSync(file.path, { force: true });
    return res
      .status(400)
      .json({ error: "Unggah video highlight atau tempel link YouTube/Twitch." });
  }

  const zoom = Math.min(2, Math.max(1, Number(req.body?.zoom) || FOCUS_DEFAULT_ZOOM));
  const follow = String(req.body?.follow) !== "false";
  const aiAnalyze = String(req.body?.aiAnalyze) === "true";
  const visionCamera = String(req.body?.visionCamera) === "true";
  const customPrompt = String(req.body?.customPrompt || "").trim().slice(0, 8000) || null;

  const project = createProject({
    mode: "focus",
    sourceType: file ? "upload" : "url",
    sourceUrl: file ? null : url,
    sourceFile: file ? file.originalname : null,
    title: file ? path.parse(file.originalname).name : url,
    focusZoom: zoom,
    focusFollow: follow,
    aiAnalyze,
    visionCamera,
    customPrompt,
  });

  if (file) {
    const dir = getProjectDir(project.id);
    fs.mkdirSync(dir, { recursive: true });
    fs.renameSync(file.path, path.join(dir, "source.mp4"));
  }

  enqueue(project.id);
  res.status(201).json(project);
});

router.get("/:id", (req, res) => {
  const project = getProject(req.params.id);
  if (!project) return res.status(404).json({ error: "Project tidak ditemukan." });
  res.json(project);
});

router.delete("/:id", (req, res) => {
  deleteProject(req.params.id);
  res.status(204).end();
});

export default router;
