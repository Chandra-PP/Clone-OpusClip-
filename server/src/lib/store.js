import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { PROJECTS_DIR } from "../config.js";

fs.mkdirSync(PROJECTS_DIR, { recursive: true });

const cache = new Map();

function projectDir(id) {
  return path.join(PROJECTS_DIR, id);
}

function projectFile(id) {
  return path.join(projectDir(id), "project.json");
}

function persist(project) {
  fs.mkdirSync(projectDir(project.id), { recursive: true });
  fs.writeFileSync(projectFile(project.id), JSON.stringify(project, null, 2));
}

export function createProject({
  sourceType,
  sourceUrl,
  sourceFile,
  title,
  captureSeconds,
  mode,
  clipCount,
  captions,
  bgMode,
  bgImage,
  badgeTitle,
  watermarkText,
  watermarkLogo,
  partBadge,
  partStart,
  focusZoom,
  focusFollow,
  aiAnalyze,
  visionCamera,
  customPrompt,
  viralLocale,
}) {
  const id = crypto.randomUUID().slice(0, 8);
  const project = {
    id,
    title: title || sourceUrl || "Untitled project",
    sourceType, // "url" | "upload" | "live"
    sourceUrl: sourceUrl || null,
    sourceFile: sourceFile || null,
    captureSeconds: captureSeconds || null, // durasi rekam untuk sourceType "live" (detik)
    mode: mode || "ai-clip", // "ai-clip" (default) | "split"
    clipCount: clipCount || null, // jumlah klip yang diminta untuk mode "split"
    captions: captions ?? true, // bakar caption karaoke? (mode "split" bisa false)
    bgMode: bgMode || null, // "blur" | "image" untuk mode "split"
    bgImage: bgImage || null, // nama file gambar background bila bgMode "image"
    badgeTitle: badgeTitle || null, // teks badge judul di atas (mode "split")
    watermarkText: watermarkText || null, // teks watermark (dipakai bila tak ada logo)
    watermarkLogo: watermarkLogo || null, // nama file logo PNG watermark
    partBadge: partBadge ?? false, // tampilkan badge "Part N" otomatis
    partStart: partStart || 1, // nomor awal untuk badge "Part N"
    focusZoom: focusZoom || null, // tingkat zoom mode "focus" (1=lebar, >1=lebih dekat)
    focusFollow: focusFollow ?? true, // mode "focus": ikuti aksi (true) atau crop tengah statis
    aiAnalyze: aiAnalyze ?? false, // mode "focus": analisa AI komentar untuk deteksi gol/tim
    visionCamera: visionCamera ?? false, // mode "focus": kamera presisi via Gemini Vision
    customPrompt: customPrompt || null, // mode "focus": prompt/instruksi + detik manual pengguna
    viralLocale: viralLocale || null, // "id" (Mode Indonesia) | "global" | null=ikut VIRAL_LOCALE
    status: "queued", // queued | processing | done | error
    stage: "queued", // queued | downloading | extracting | transcribing | analyzing | rendering | done | error
    stageLabel: "Menunggu antrian",
    progress: 0,
    error: null,
    duration: null,
    thumbnail: null,
    language: null,
    analysisEngine: null, // "claude" | "heuristic"
    transcript: null,
    clips: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  cache.set(id, project);
  persist(project);
  return project;
}

export function getProject(id) {
  if (cache.has(id)) return cache.get(id);
  const file = projectFile(id);
  if (!fs.existsSync(file)) return null;
  const project = JSON.parse(fs.readFileSync(file, "utf8"));
  cache.set(id, project);
  return project;
}

export function listProjects() {
  const ids = fs.existsSync(PROJECTS_DIR)
    ? fs.readdirSync(PROJECTS_DIR).filter((d) => fs.existsSync(projectFile(d)))
    : [];
  return ids
    .map((id) => getProject(id))
    .filter(Boolean)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
    .map(summarize);
}

// Versi ringan untuk list (tanpa transkrip penuh)
function summarize(p) {
  const { transcript, ...rest } = p;
  return { ...rest, clipCount: p.clips?.length ?? 0 };
}

export function updateProject(id, patch) {
  const project = getProject(id);
  if (!project) return null;
  Object.assign(project, patch, { updatedAt: new Date().toISOString() });
  persist(project);
  return project;
}

export function deleteProject(id) {
  cache.delete(id);
  fs.rmSync(projectDir(id), { recursive: true, force: true });
}

export function getProjectDir(id) {
  return projectDir(id);
}

// Saat server restart, project yang nyangkut "processing" ditandai error
export function recoverInterrupted() {
  for (const summary of listProjects()) {
    if (summary.status === "processing" || summary.status === "queued") {
      updateProject(summary.id, {
        status: "error",
        stage: "error",
        stageLabel: "Terputus saat server berhenti",
        error: "Proses terputus karena server di-restart. Hapus project ini dan coba lagi.",
      });
    }
  }
}
