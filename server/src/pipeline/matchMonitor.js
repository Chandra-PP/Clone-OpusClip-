import fs from "node:fs";
import path from "node:path";
import {
  getSession,
  updateSession,
  addEvent,
  updateEvent,
  getClipsDir,
} from "../lib/sessions.js";
import { createProject, getProjectDir, updateProject } from "../lib/store.js";
import { enqueue } from "./run.js";
import { startCapture, extractHighlight } from "./capture.js";
import { createAudioDetector } from "./detectors/audio.js";
import { createScoreApiPoller } from "./detectors/scoreApi.js";
import { createOcrDetector } from "./detectors/ocr.js";
import { CLIP_PRE_SECONDS, CLIP_POST_SECONDS, TRIGGER_COOLDOWN_SECONDS } from "../config.js";

// Runtime per sesi yang sedang berjalan (proses + detektor + state cooldown).
const running = new Map();

export function isRunning(id) {
  return running.has(id);
}

/** Mulai perekaman + deteksi untuk sebuah sesi. */
export function startSession(id) {
  if (running.has(id)) return { already: true };
  const session = getSession(id);
  if (!session) throw new Error("Sesi tidak ditemukan.");

  fs.mkdirSync(getClipsDir(id), { recursive: true });

  const rt = { lastTriggerAt: 0, detectors: [], timers: new Set(), notes: [] };

  // --- Detektor suara (hanya bila ada perangkat audio loopback) ---
  let audioDetector = null;
  if (session.detectors?.audio && session.audioDevice) {
    audioDetector = createAudioDetector({
      onTrigger: (t) => handleTrigger(id, rt, t),
    });
  } else if (session.detectors?.audio && !session.audioDevice) {
    rt.notes.push("Deteksi suara diminta tapi tak ada perangkat audio loopback — dilewati.");
  }

  // --- Perekam layar (buffer bergulir) ---
  const capture = startCapture(session, {
    onLoudness: (lufs) => audioDetector?.feed(lufs),
    onLog: (line) => {
      // Hanya catat baris error penting agar tak membanjiri.
      if (/error|fail|unable|invalid|denied/i.test(line)) rt.notes.push(line.slice(0, 200));
    },
  });
  rt.capture = capture;

  capture.child.on("close", (code) => {
    // Bila ffmpeg mati tak terduga saat sesi masih dianggap jalan, tandai error.
    if (running.has(id) && code && code !== 255) {
      const tail = capture.getStderr?.() || "";
      stopSession(id, {
        error: `Perekaman berhenti tak terduga (kode ${code}). ${tail.slice(-300)}`,
      });
    }
  });

  // --- Detektor API skor langsung ---
  if (session.detectors?.api) {
    const poller = createScoreApiPoller({
      fixtureId: session.apiFixtureId,
      onEvent: (t) => handleTrigger(id, rt, t),
      onError: (msg) => pushNote(id, `API skor: ${msg}`),
    });
    if (poller.enabled) {
      poller.start();
      rt.detectors.push(poller);
    } else {
      rt.notes.push(`Deteksi API nonaktif: ${poller.reason}`);
    }
  }

  // --- Detektor OCR papan skor ---
  if (session.detectors?.ocr) {
    const ocr = createOcrDetector(session, {
      region: session.ocrRegion,
      onTrigger: (t) => handleTrigger(id, rt, t),
      onError: (msg) => pushNote(id, `OCR: ${msg}`),
    });
    if (ocr.enabled) {
      ocr.start();
      rt.detectors.push(ocr);
    } else {
      rt.notes.push(`Deteksi OCR nonaktif: ${ocr.reason}`);
    }
  }

  running.set(id, rt);
  updateSession(id, {
    state: "running",
    startedAt: new Date().toISOString(),
    stoppedAt: null,
    lastError: null,
    notes: rt.notes,
  });
  return { started: true, notes: rt.notes };
}

/** Hentikan sesi: matikan perekam & detektor. */
export async function stopSession(id, { error } = {}) {
  const rt = running.get(id);
  running.delete(id);
  if (rt) {
    for (const t of rt.timers) clearTimeout(t);
    for (const d of rt.detectors) {
      try {
        d.stop();
      } catch {
        /* abaikan */
      }
    }
    try {
      await rt.capture?.stop?.();
    } catch {
      /* abaikan */
    }
  }
  updateSession(id, {
    state: error ? "error" : "stopped",
    stoppedAt: new Date().toISOString(),
    ...(error ? { lastError: error } : {}),
  });
  return { stopped: true };
}

/** Pemicu manual (tombol "Tes klip sekarang"). */
export function triggerNow(id) {
  const rt = running.get(id);
  if (!rt) throw new Error("Sesi belum berjalan — mulai dulu sebelum menguji klip.");
  handleTrigger(id, rt, { reason: "manual", detail: "Pemicu manual (uji)" }, true);
  return { ok: true };
}

/**
 * Tangani satu pemicu: terapkan cooldown gabungan, catat event, lalu jadwalkan
 * pemotongan highlight setelah jendela "post" terlewati.
 */
function handleTrigger(id, rt, { reason, detail }, force = false) {
  const now = Date.now();
  if (!force && now - rt.lastTriggerAt < TRIGGER_COOLDOWN_SECONDS * 1000) {
    return; // momen yang sama dari detektor lain / pemicu beruntun
  }
  rt.lastTriggerAt = now;

  const session = getSession(id);
  if (!session) return;
  const pre = session.preSeconds || CLIP_PRE_SECONDS;
  const post = session.postSeconds || CLIP_POST_SECONDS;

  const event = addEvent(id, { reason, detail, status: "capturing" });
  updateSession(id, { stats: bumpStat(session.stats, "triggers") });

  // Tunggu sampai jendela "post" terekam, lalu potong.
  const timer = setTimeout(() => {
    rt.timers.delete(timer);
    finalizeClip(id, event, now, pre, post).catch((err) => {
      updateEvent(id, event.id, { status: "error", error: String(err?.message || err) });
    });
  }, post * 1000 + 1500);
  if (typeof timer.unref === "function") timer.unref();
  rt.timers.add(timer);
}

async function finalizeClip(id, event, triggerMs, pre, post) {
  const session = getSession(id);
  if (!session) return;

  const safeReason = event.reason || "clip";
  const fileName = `clip_${stamp(triggerMs)}_${safeReason}.mp4`;
  const outFile = path.join(getClipsDir(id), fileName);

  await extractHighlight(session, triggerMs, pre, post, outFile);

  const fileUrl = `/clips/${id}/clips/${fileName}`;
  updateEvent(id, event.id, { status: "done", file: fileName, fileUrl });
  updateSession(id, { stats: bumpStat(getSession(id).stats, "clips") });

  // Output "clip": kirim highlight ke pipeline ClipForge (9:16 + caption).
  if (session.output === "clip") {
    const project = createProject({
      sourceType: "upload",
      title: `${session.title} — ${event.detail || safeReason}`,
    });
    const dir = getProjectDir(project.id);
    fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(outFile, path.join(dir, "source.mp4"));
    updateProject(project.id, { origin: "match", sessionId: id });
    enqueue(project.id);
    updateEvent(id, event.id, { projectId: project.id });
  }
}

function pushNote(id, note) {
  const rt = running.get(id);
  if (rt) {
    rt.notes.push(note);
    if (rt.notes.length > 30) rt.notes.shift();
    updateSession(id, { notes: rt.notes });
  }
}

function bumpStat(stats, key) {
  const s = { triggers: 0, clips: 0, ...(stats || {}) };
  s[key] = (s[key] || 0) + 1;
  return s;
}

function stamp(ms) {
  return new Date(ms).toISOString().replace(/[:.]/g, "-").slice(0, 19);
}
