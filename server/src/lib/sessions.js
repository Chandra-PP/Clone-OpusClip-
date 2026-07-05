import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { SESSIONS_DIR } from "../config.js";

// Tiap sesi punya folder sendiri (storage/sessions/<id>) berisi session.json,
// buffer/ (segmen rekaman bergulir), dan clips/ (highlight hasil potong).
fs.mkdirSync(SESSIONS_DIR, { recursive: true });

const cache = new Map();

function sessionDir(id) {
  return path.join(SESSIONS_DIR, id);
}
function sessionFile(id) {
  return path.join(sessionDir(id), "session.json");
}

function persist(s) {
  fs.mkdirSync(sessionDir(s.id), { recursive: true });
  fs.writeFileSync(sessionFile(s.id), JSON.stringify(s, null, 2));
}

export function getSessionDir(id) {
  return sessionDir(id);
}
export function getBufferDir(id) {
  return path.join(sessionDir(id), "buffer");
}
export function getClipsDir(id) {
  return path.join(sessionDir(id), "clips");
}

export function createSession(input) {
  const id = crypto.randomUUID().slice(0, 8);
  const session = {
    id,
    title: input.title?.trim() || "Pertandingan",
    captureMode: input.captureMode === "window" ? "window" : "desktop", // desktop | window
    windowTitle: input.windowTitle?.trim() || null, // judul jendela untuk gdigrab
    audioDevice: input.audioDevice?.trim() || null, // nama device dshow loopback
    detectors: {
      audio: Boolean(input.detectors?.audio),
      ocr: Boolean(input.detectors?.ocr),
      api: Boolean(input.detectors?.api),
    },
    ocrRegion: input.ocrRegion || null, // {x,y,w,h} posisi papan skor
    apiFixtureId: input.apiFixtureId ? String(input.apiFixtureId).trim() : null,
    output: input.output === "clip" ? "clip" : "raw", // raw = simpan highlight; clip = pipeline 9:16
    preSeconds: input.preSeconds || null,
    postSeconds: input.postSeconds || null,
    state: "idle", // idle | running | stopped | error
    startedAt: null,
    stoppedAt: null,
    lastError: null,
    stats: { triggers: 0, clips: 0 },
    events: [],
    createdAt: new Date().toISOString(),
  };
  cache.set(id, session);
  persist(session);
  return session;
}

export function getSession(id) {
  if (cache.has(id)) return cache.get(id);
  const file = sessionFile(id);
  if (!fs.existsSync(file)) return null;
  const s = JSON.parse(fs.readFileSync(file, "utf8"));
  cache.set(id, s);
  return s;
}

export function listSessions() {
  const ids = fs.existsSync(SESSIONS_DIR)
    ? fs.readdirSync(SESSIONS_DIR).filter((d) => fs.existsSync(sessionFile(d)))
    : [];
  return ids
    .map(getSession)
    .filter(Boolean)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

export function updateSession(id, patch) {
  const s = getSession(id);
  if (!s) return null;
  Object.assign(s, patch);
  persist(s);
  return s;
}

export function deleteSession(id) {
  cache.delete(id);
  fs.rmSync(sessionDir(id), { recursive: true, force: true });
}

/** Tambah entri event ke log sesi. Mengembalikan event yang dibuat. */
export function addEvent(id, event) {
  const s = getSession(id);
  if (!s) return null;
  const e = {
    id: crypto.randomUUID().slice(0, 6),
    at: new Date().toISOString(),
    status: "capturing",
    ...event,
  };
  s.events.unshift(e);
  if (s.events.length > 200) s.events.length = 200;
  persist(s);
  return e;
}

export function updateEvent(id, eventId, patch) {
  const s = getSession(id);
  if (!s) return null;
  const e = s.events.find((x) => x.id === eventId);
  if (!e) return null;
  Object.assign(e, patch);
  persist(s);
  return e;
}

// Saat server restart, proses ffmpeg perekam mati. Sesi yang "running" ditandai stopped.
export function recoverSessions() {
  for (const s of listSessions()) {
    if (s.state === "running") {
      updateSession(s.id, {
        state: "stopped",
        stoppedAt: new Date().toISOString(),
        lastError: "Perekaman terhenti karena server di-restart. Mulai lagi bila perlu.",
      });
    }
  }
}
