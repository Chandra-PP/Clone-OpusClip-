import fs from "node:fs";
import path from "node:path";
import { getProject, updateProject, getProjectDir } from "../lib/store.js";
import { extractAudio, getDuration, makeThumbnail } from "./media.js";
import { transcribe } from "./transcribe.js";
import { renderPortraitSegment } from "./reels.js";
import { REELS_DEFAULT_CLIPS, REELS_MAX_CLIPS } from "../config.js";

/**
 * Pipeline mode "Split → Portrait":
 * Membagi video upload menjadi N klip berurutan (sama panjang) dan merender tiap klip
 * ke 9:16 dengan video di tengah + background blur/gambar. Transkripsi hanya dijalankan
 * bila pengguna mengaktifkan caption — jadi untuk video panjang ini jauh lebih cepat.
 *
 * Dipanggil dari run.js saat project.mode === "split".
 */
export async function processSplit(projectId) {
  const project = getProject(projectId);
  if (!project) return;
  const dir = getProjectDir(projectId);
  fs.mkdirSync(dir, { recursive: true });

  updateProject(projectId, { status: "processing" });

  const sourceFile = path.join(dir, "source.mp4");
  if (!fs.existsSync(sourceFile)) {
    throw new Error("File video sumber tidak ditemukan.");
  }

  // 1. Persiapan: durasi + thumbnail
  updateProject(projectId, { stage: "preparing", stageLabel: "Menyiapkan video", progress: 2 });
  const duration = await getDuration(sourceFile);
  if (!duration || duration <= 0) {
    throw new Error("Durasi video tidak terbaca. Pastikan file video valid.");
  }
  await makeThumbnail(sourceFile, path.join(dir, "thumb.jpg"), Math.min(3, duration / 2));
  updateProject(projectId, { duration, thumbnail: "thumb.jpg" });

  // 2. (Opsional) Transkripsi untuk caption karaoke
  let transcript = null;
  if (project.captions) {
    updateProject(projectId, {
      stage: "transcribing",
      stageLabel: "Transkripsi untuk caption (lokal)",
      progress: 5,
    });
    const audioFile = await extractAudio(sourceFile, dir, (pct) =>
      updateProject(projectId, { progress: 5 + (pct / 100) * 5 })
    );
    transcript = await transcribe(audioFile, duration, (pct) =>
      updateProject(projectId, { progress: 10 + (pct / 100) * 20 })
    );
    updateProject(projectId, { transcript, language: transcript.language });
    fs.rmSync(audioFile, { force: true });
  }

  // 3. Hitung segmen berurutan (sama panjang)
  const count = Math.max(2, Math.min(REELS_MAX_CLIPS, project.clipCount || REELS_DEFAULT_CLIPS));
  const segLen = duration / count;
  const segments = [];
  for (let i = 0; i < count; i++) {
    const start = i * segLen;
    const end = Math.min(duration, (i + 1) * segLen);
    if (end - start < 0.5) continue; // buang ekor yang terlalu pendek
    segments.push({ start, end });
  }

  const bgImage =
    project.bgMode === "image" && project.bgImage ? path.join(dir, project.bgImage) : null;
  const watermarkLogoPath = project.watermarkLogo ? path.join(dir, project.watermarkLogo) : null;
  const partStart = project.partStart || 1;

  // 4. Render tiap segmen
  const renderBase = project.captions ? 30 : 5; // sisakan ruang progress untuk transkripsi
  const renderSpan = 100 - renderBase;
  const rendered = [];
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const segStartPct = renderBase + (renderSpan * i) / segments.length;
    updateProject(projectId, {
      stage: "rendering",
      stageLabel: `Render klip ${i + 1}/${segments.length}`,
      progress: Math.round(segStartPct * 10) / 10,
    });
    const files = await renderPortraitSegment({
      sourceFile,
      projectDir: dir,
      index: i,
      start: seg.start,
      duration: seg.end - seg.start,
      bgMode: project.bgMode,
      bgImage,
      transcript,
      badgeTitle: project.badgeTitle,
      partLabel: project.partBadge ? `Part ${partStart + i}` : null,
      watermarkText: project.watermarkText,
      watermarkLogoPath,
      onProgress: (pct) => {
        const overall = renderBase + (renderSpan * (i + pct / 100)) / segments.length;
        updateProject(projectId, { progress: Math.round(overall * 10) / 10 });
      },
    });
    rendered.push({
      id: `c${i + 1}`,
      title: `${project.title} — Bagian ${i + 1}`,
      start: seg.start,
      end: seg.end,
      duration: seg.end - seg.start,
      ...files,
    });
    updateProject(projectId, { clips: rendered });
  }

  updateProject(projectId, {
    status: "done",
    stage: "done",
    stageLabel: "Selesai",
    progress: 100,
  });
}
