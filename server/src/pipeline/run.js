import fs from "node:fs";
import path from "node:path";
import { getProject, updateProject, getProjectDir } from "../lib/store.js";
import { fetchMetadata, downloadVideo, recordLiveStream } from "./download.js";
import { extractAudio, getDuration, makeThumbnail } from "./media.js";
import { transcribe } from "./transcribe.js";
import { analyzeTranscript } from "./analyze.js";
import { renderClip } from "./render.js";
import { processSplit } from "./runSplit.js";
import { processFocus } from "./runFocus.js";

// Bobot tiap tahap pada progress bar keseluruhan
const STAGE_WEIGHTS = {
  downloading: [0, 30],
  extracting: [30, 35],
  transcribing: [35, 60],
  analyzing: [60, 70],
  rendering: [70, 100],
};

const queue = [];
let busy = false;

export function enqueue(projectId) {
  queue.push(projectId);
  drain();
}

async function drain() {
  if (busy) return;
  const projectId = queue.shift();
  if (!projectId) return;
  busy = true;
  try {
    await processProject(projectId);
  } catch (err) {
    updateProject(projectId, {
      status: "error",
      stage: "error",
      stageLabel: "Gagal",
      error: String(err?.message || err),
    });
    console.error(`[pipeline] project ${projectId} gagal:`, err);
  } finally {
    busy = false;
    drain();
  }
}

function stageProgress(projectId, stage, label) {
  const [from, to] = STAGE_WEIGHTS[stage];
  updateProject(projectId, { stage, stageLabel: label, progress: from });
  return (pct) => {
    const overall = from + ((to - from) * Math.max(0, Math.min(100, pct))) / 100;
    updateProject(projectId, { progress: Math.round(overall * 10) / 10 });
  };
}

async function processProject(projectId) {
  const project = getProject(projectId);
  if (!project) return;

  // Mode "Split → Portrait" punya pipeline sendiri (tanpa AI / pemilihan momen).
  if (project.mode === "split") {
    return processSplit(projectId);
  }

  // Mode "Klip Highlight Fokus" — reframe 9:16 yang mengikuti bola & pemain.
  if (project.mode === "focus") {
    return processFocus(projectId);
  }

  const dir = getProjectDir(projectId);
  fs.mkdirSync(dir, { recursive: true });

  updateProject(projectId, { status: "processing" });

  // 1. Sumber video
  let sourceFile;
  if (project.sourceType === "live") {
    const minutes = Math.round((project.captureSeconds ?? 600) / 60);
    const onProgress = stageProgress(
      projectId,
      "downloading",
      `Merekam livestream (~${minutes} menit, real-time)`
    );
    try {
      const meta = await fetchMetadata(project.sourceUrl);
      updateProject(projectId, { title: meta.title });
    } catch {
      // metadata gagal bukan masalah fatal, lanjut rekam
    }
    sourceFile = await recordLiveStream(project.sourceUrl, dir, project.captureSeconds, onProgress);
  } else if (project.sourceType === "url") {
    const onProgress = stageProgress(projectId, "downloading", "Mengunduh video");
    try {
      const meta = await fetchMetadata(project.sourceUrl);
      if (meta.isLive) {
        throw new Error(
          "Link ini sedang LIVE. Pakai menu 'Live stream' agar bisa merekam jendela waktu tertentu, " +
          "bukan menu video biasa."
        );
      }
      updateProject(projectId, { title: meta.title, duration: meta.duration });
    } catch (err) {
      if (/sedang LIVE/.test(String(err?.message))) throw err;
      // metadata gagal bukan masalah fatal, lanjut download
    }
    sourceFile = await downloadVideo(project.sourceUrl, dir, onProgress);
  } else {
    stageProgress(projectId, "downloading", "Menyiapkan file upload")(100);
    sourceFile = path.join(dir, "source.mp4");
  }
  if (!fs.existsSync(sourceFile)) {
    throw new Error("File video sumber tidak ditemukan setelah pengunduhan.");
  }

  const duration = await getDuration(sourceFile);
  await makeThumbnail(sourceFile, path.join(dir, "thumb.jpg"), Math.min(3, (duration ?? 6) / 2));
  updateProject(projectId, { duration, thumbnail: "thumb.jpg" });

  // 2. Ekstrak audio
  const onAudio = stageProgress(projectId, "extracting", "Mengekstrak audio");
  const audioFile = await extractAudio(sourceFile, dir, onAudio);

  // 3. Transkripsi Whisper
  const onTranscribe = stageProgress(projectId, "transcribing", "Transkripsi dengan Whisper (lokal)");
  const transcript = await transcribe(audioFile, duration, onTranscribe);
  updateProject(projectId, { transcript, language: transcript.language });

  // 4. Analisis highlight
  const onAnalyze = stageProgress(projectId, "analyzing", "AI mencari momen terbaik");
  const { engine, clips } = await analyzeTranscript(transcript, duration, {
    userInstructions: project.customPrompt || "",
    // Per-project override; kosong = ikut default VIRAL_LOCALE (Mode Indonesia).
    locale: project.viralLocale || undefined,
  });
  onAnalyze(100);
  if (!clips.length) {
    throw new Error("Tidak ditemukan momen yang layak dijadikan klip pada video ini.");
  }
  updateProject(projectId, { analysisEngine: engine });

  // 5. Render tiap klip
  const rendered = [];
  for (let i = 0; i < clips.length; i++) {
    const onRender = stageProgress(projectId, "rendering", `Render klip ${i + 1}/${clips.length}`);
    const base = (i / clips.length) * 100;
    const files = await renderClip({
      sourceFile,
      transcript,
      clip: clips[i],
      index: i,
      projectDir: dir,
      onProgress: (pct) => onRender(base + pct / clips.length),
    });
    rendered.push({ id: `c${i + 1}`, ...clips[i], ...files, duration: clips[i].end - clips[i].start });
    updateProject(projectId, { clips: rendered });
  }

  // 6. Bersih-bersih file kerja
  fs.rmSync(audioFile, { force: true });

  updateProject(projectId, {
    status: "done",
    stage: "done",
    stageLabel: "Selesai",
    progress: 100,
  });
}
