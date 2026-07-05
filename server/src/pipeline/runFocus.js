import fs from "node:fs";
import path from "node:path";
import { getProject, updateProject, getProjectDir } from "../lib/store.js";
import { fetchMetadata, downloadVideo } from "./download.js";
import { getDuration, makeThumbnail, extractAudio } from "./media.js";
import { transcribe } from "./transcribe.js";
import { analyzeGoals, enrichGoals, parseManualTimestamps } from "./focusAnalyzeAI.js";
import { geminiConfigured, trackBallPath, analyzeGoalsGemini } from "./focusVisionGemini.js";
import {
  getVideoSize,
  analyzeActionPath,
  smoothPath,
  findPeaks,
  renderFocusClip,
} from "./focus.js";
import { buildFocusCaption } from "./focusCaption.js";
import {
  FOCUS_DEFAULT_ZOOM,
  FOCUS_SINGLE_MAX_SECONDS,
  FOCUS_MAX_CLIPS,
  FOCUS_MIN_GAP_SECONDS,
  FOCUS_CLIP_PRE_SECONDS,
  FOCUS_CLIP_POST_SECONDS,
  FOCUS_MAX_CLIP_SECONDS,
} from "../config.js";

/**
 * Pipeline mode "focus": ubah sebuah highlight menjadi klip 9:16 yang
 * OTOMATIS mengikuti aksi (bola + pemain yang mencetak gol) dengan menggeser/
 * memperbesar bingkai ke titik gerakan terkuat. Tanpa transkripsi/AI teks —
 * murni analisis gerakan + FFmpeg.
 *
 * Dipanggil dari run.js saat project.mode === "focus".
 */
export async function processFocus(projectId) {
  const project = getProject(projectId);
  if (!project) return;
  const dir = getProjectDir(projectId);
  fs.mkdirSync(dir, { recursive: true });

  updateProject(projectId, { status: "processing" });

  // Judul untuk caption. Untuk url, project.title masih berupa link; akan diganti
  // judul asli video setelah fetchMetadata (variabel lokal ini dipakai saat membuat caption).
  let videoTitle = project.title;

  // 1. Sumber video (upload sudah berada di source.mp4; url diunduh dulu).
  let sourceFile = path.join(dir, "source.mp4");
  if (project.sourceType === "url") {
    updateProject(projectId, { stage: "downloading", stageLabel: "Mengunduh video", progress: 2 });
    try {
      const meta = await fetchMetadata(project.sourceUrl);
      if (meta.isLive) {
        throw new Error("Link ini sedang LIVE — pakai menu 'Live stream' lebih dulu, baru proses fokus.");
      }
      if (meta.title) videoTitle = meta.title; // judul asli YouTube/Twitch
      updateProject(projectId, { title: videoTitle, duration: meta.duration });
    } catch (err) {
      if (/sedang LIVE/.test(String(err?.message))) throw err;
      // metadata gagal bukan fatal
    }
    sourceFile = await downloadVideo(project.sourceUrl, dir, (pct) =>
      updateProject(projectId, { progress: 2 + (pct / 100) * 23 })
    );
  }
  if (!fs.existsSync(sourceFile)) {
    throw new Error("File video sumber tidak ditemukan.");
  }

  // 2. Probe dimensi + durasi.
  updateProject(projectId, { stage: "preparing", stageLabel: "Membaca video", progress: 26 });
  const { width: inW, height: inH } = await getVideoSize(sourceFile);
  if (!inW || !inH) throw new Error("Dimensi video tidak terbaca. Pastikan file video valid.");
  const duration = await getDuration(sourceFile);
  if (!duration || duration <= 0) throw new Error("Durasi video tidak terbaca.");
  await makeThumbnail(sourceFile, path.join(dir, "thumb.jpg"), Math.min(3, duration / 2));
  updateProject(projectId, { duration, thumbnail: "thumb.jpg" });

  // 3. Analisis gerakan (cari jalur aksi + momen puncak).
  updateProject(projectId, {
    stage: "analyzing",
    stageLabel: "Menganalisis gerakan (mengikuti bola & pemain)",
    progress: 30,
  });
  const { samples, peakT, fps } = await analyzeActionPath(sourceFile, {
    onProgress: (sec) =>
      updateProject(projectId, { progress: Math.min(45, 30 + (sec / duration) * 15) }),
  });
  const smoothed = smoothPath(samples, fps);

  // 4. Tentukan jendela klip.
  const pre = FOCUS_CLIP_PRE_SECONDS;
  const post = FOCUS_CLIP_POST_SECONDS;
  let windows;
  let analysisEngine = "motion";

  // 4a. Penentuan momen.
  //   • MANUAL: bila prompt pengguna berisi detik (hasil analisanya sendiri) → klip
  //     tepat di detik itu (paling akurat), caption dilengkapi DeepSeek + prompt.
  //   • AI: Gemini menonton video → temukan semua gol; DeepSeek + transkrip melengkapi.
  //   Prompt pengguna selalu disisipkan ke AI untuk menguatkan akurasi.
  let aiGoals = null;
  const userInstructions = (project.customPrompt || "").trim();
  // Detik manual hanya yang masuk akal (dalam durasi video).
  const manualTimes = parseManualTimestamps(userInstructions).filter((t) => t >= 0 && t < duration);

  if (manualTimes.length) {
    // ── MODE MANUAL: pakai detik dari pengguna ──
    updateProject(projectId, {
      stage: "analyzing",
      stageLabel: `Memakai ${manualTimes.length} momen manual dari prompt Anda`,
      progress: 50,
    });
    aiGoals = manualTimes.map((t) => ({ t, team: null, scorer: null, description: "" }));
    analysisEngine = "manual";

    // Lengkapi caption: transkrip (bila Analisa AI dicentang) + instruksi pengguna.
    let transcript = null;
    if (project.aiAnalyze) {
      try {
        updateProject(projectId, { stage: "transcribing", stageLabel: "Transkripsi komentar (Whisper)", progress: 60 });
        const audioFile = await extractAudio(sourceFile, dir, () => {});
        transcript = await transcribe(audioFile, duration, (pct) =>
          updateProject(projectId, { progress: 60 + (pct / 100) * 8 })
        );
        fs.rmSync(audioFile, { force: true });
      } catch (err) {
        pushNote(projectId, `Transkrip dilewati: ${String(err?.message || err).slice(0, 140)}`);
      }
    }
    try {
      updateProject(projectId, { stage: "analyzing", stageLabel: "Melengkapi caption dari prompt & komentar", progress: 70 });
      aiGoals = await enrichGoals(aiGoals, transcript, { videoTitle, userInstructions });
      analysisEngine = transcript ? "manual+deepseek" : "manual+prompt";
    } catch (err) {
      pushNote(projectId, `Pelengkapan caption dilewati: ${String(err?.message || err).slice(0, 140)}`);
    }
  } else if (project.aiAnalyze && duration > FOCUS_SINGLE_MAX_SECONDS) {
    // ── MODE AI: Gemini video + DeepSeek ──
    if (geminiConfigured()) {
      try {
        updateProject(projectId, {
          stage: "analyzing",
          stageLabel: "Gemini menonton video & mencari semua gol",
          progress: 46,
        });
        const g = await analyzeGoalsGemini(sourceFile, duration, {
          videoTitle,
          userInstructions,
          onProgress: (p) => updateProject(projectId, { progress: 46 + (p / 100) * 18 }),
        });
        if (g?.length) {
          aiGoals = g;
          analysisEngine = "gemini-video";
        }
      } catch (err) {
        pushNote(projectId, `Gemini video gagal: ${String(err?.message || err).slice(0, 160)}`);
      }
    }

    try {
      updateProject(projectId, {
        stage: "transcribing",
        stageLabel: "Transkripsi komentar (Whisper lokal)",
        progress: 66,
      });
      const audioFile = await extractAudio(sourceFile, dir, (pct) =>
        updateProject(projectId, { progress: 66 + (pct / 100) * 2 })
      );
      const transcript = await transcribe(audioFile, duration, (pct) =>
        updateProject(projectId, { progress: 68 + (pct / 100) * 6 })
      );
      fs.rmSync(audioFile, { force: true });

      if (aiGoals) {
        updateProject(projectId, { stageLabel: "DeepSeek melengkapi tim, pemain & caption" });
        aiGoals = await enrichGoals(aiGoals, transcript, { videoTitle, userInstructions });
        analysisEngine = "gemini-video+deepseek";
      } else {
        updateProject(projectId, { stageLabel: "AI menganalisa gol dari komentar" });
        const result = await analyzeGoals(transcript, duration, { videoTitle, userInstructions });
        if (result.goals?.length) {
          aiGoals = result.goals;
          analysisEngine = `ai:${result.engine}`;
        }
        if (result.warning) pushNote(projectId, `Analisa AI fallback: ${result.warning}`);
      }
    } catch (err) {
      pushNote(projectId, `Transkrip/DeepSeek dilewati: ${String(err?.message || err).slice(0, 160)}`);
    }
  }

  if (aiGoals) {
    // Jendela per GOL (anchor = waktu gol dari AI), lalu gabung yang tumpang tindih.
    windows = mergeWindows(
      aiGoals.map((g) => ({ start: Math.max(0, g.t - pre), end: Math.min(duration, g.t + post), peak: g.t, goals: [g] })),
      duration
    );
  } else if (duration <= FOCUS_SINGLE_MAX_SECONDS) {
    windows = [{ start: 0, end: duration, peak: peakT, goals: null }];
  } else {
    // Tanpa AI: pakai puncak energi gerakan sebagai anchor momen.
    let peaks = findPeaks(samples, fps, {
      maxPeaks: FOCUS_MAX_CLIPS,
      minGapSeconds: FOCUS_MIN_GAP_SECONDS,
    });
    if (!peaks.length) peaks = [peakT];
    windows = mergeWindows(
      peaks.map((p) => ({ start: Math.max(0, p - pre), end: Math.min(duration, p + post), peak: p, goals: null })),
      duration
    );
  }
  updateProject(projectId, { analysisEngine });

  // 5. Render tiap klip fokus + caption siap-salin.
  updateProject(projectId, {
    stage: "rendering",
    stageLabel: `Merender ${windows.length} klip fokus 9:16`,
    progress: 60,
  });

  const clipsDir = path.join(dir, "clips");
  fs.mkdirSync(clipsDir, { recursive: true });
  const total = windows.length;
  const rendered = [];

  for (let i = 0; i < total; i++) {
    const w = windows[i];
    const clipDur = w.end - w.start;
    const peakRelT = Math.max(0, w.peak - w.start);
    const name = `clip-${String(i + 1).padStart(2, "0")}`;
    const outFile = path.join(clipsDir, `${name}.mp4`);
    const thumbFile = path.join(clipsDir, `${name}.jpg`);

    // Jalur kamera relatif terhadap awal klip (t keluaran). Default: analisa gerakan.
    const motionPath = () =>
      smoothed
        .filter((p) => p.t >= w.start - 0.5 && p.t <= w.end + 0.5)
        .map((p) => ({ t: Math.max(0, p.t - w.start), x: p.x }));

    let windowPath;
    if (project.visionCamera && geminiConfigured()) {
      try {
        updateProject(projectId, {
          stage: "rendering",
          stageLabel: `Kamera presisi Gemini — klip ${i + 1}/${total}`,
        });
        const cam = await trackBallPath(sourceFile, { start: w.start, end: w.end });
        windowPath = smoothPath(cam.samples, cam.fps); // haluskan jalur dari Gemini
      } catch (err) {
        pushNote(projectId, `Kamera Gemini klip ${i + 1} gagal, pakai gerakan: ${String(err?.message || err).slice(0, 140)}`);
        windowPath = motionPath();
      }
    } else {
      windowPath = motionPath();
    }

    const base = 60 + (39 * i) / total;
    const { cropW, cropH } = await renderFocusClip({
      sourceFile,
      outFile,
      thumbFile,
      inW,
      inH,
      path: windowPath,
      peakRelT,
      start: w.start,
      duration: clipDur,
      zoom: project.focusZoom || FOCUS_DEFAULT_ZOOM,
      follow: project.focusFollow !== false,
      onProgress: (pct) =>
        updateProject(projectId, { progress: Math.min(99, base + (pct / 100) * (39 / total)) }),
    });

    const primaryGoal = w.goals?.[0] || null;
    const cap = buildFocusCaption(videoTitle, i, total, primaryGoal);
    rendered.push({
      id: `c${i + 1}`,
      title: cap.title,
      summary: cap.caption, // caption siap-salin (tombol "Salin caption")
      hashtags: cap.hashtags,
      start: w.start,
      end: w.end,
      duration: clipDur,
      file: `clips/${name}.mp4`,
      thumbnail: `clips/${name}.jpg`,
      reframe: { mode: "focus", cropW, cropH, source: `${inW}x${inH}` },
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

/**
 * Gabungkan jendela yang tumpang tindih (aksi berlanjut) menjadi satu klip panjang,
 * sambil mengumpulkan info gol di tiap jendela. Batasi panjang & cegah klip stub.
 */
function mergeWindows(raw, duration) {
  const sorted = raw.slice().sort((a, b) => a.start - b.start);
  const merged = [];
  for (const w of sorted) {
    const last = merged[merged.length - 1];
    if (last && w.start <= last.end) {
      last.end = Math.max(last.end, w.end);
      if (w.goals) last.goals = [...(last.goals || []), ...w.goals];
    } else {
      merged.push({ start: w.start, end: w.end, peak: w.peak, goals: w.goals ? [...w.goals] : null });
    }
  }
  return merged.map((m) => {
    let { start, end } = m;
    if (end - start > FOCUS_MAX_CLIP_SECONDS) end = start + FOCUS_MAX_CLIP_SECONDS;
    if (end - start < 30) start = Math.max(0, end - 30);
    return { start, end, peak: Math.min(Math.max(m.peak, start), end), goals: m.goals };
  });
}

/** Tambah catatan singkat ke project (mis. alasan AI dilewati) untuk transparansi. */
function pushNote(projectId, note) {
  const p = getProject(projectId);
  const notes = Array.isArray(p?.notes) ? p.notes : [];
  notes.push(note);
  updateProject(projectId, { notes: notes.slice(-20) });
}
