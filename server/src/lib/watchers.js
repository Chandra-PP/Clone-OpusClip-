import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { STORAGE_DIR, MONITOR_MAX_PER_CHECK } from "../config.js";
import { platformOf } from "../pipeline/download.js";

// Daftar akun yang dipantau disimpan dalam satu file JSON (bukan per-folder seperti
// project) karena ringan dan jarang berubah.
const FILE = path.join(STORAGE_DIR, "watchers.json");

let watchers = load();

function load() {
  try {
    const data = JSON.parse(fs.readFileSync(FILE, "utf8"));
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

function persist() {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(watchers, null, 2));
}

const MAX_SEEN = 500; // simpan ID terakhir saja agar file tak membengkak

/** Buat watcher baru. Mengembalikan objek watcher (termasuk field internal). */
export function addWatcher({ url, label, maxPerCheck }) {
  const clean = String(url || "").trim();
  if (!/^https?:\/\//i.test(clean)) {
    throw new Error("URL akun tidak valid. Tempel link profil X atau TikTok.");
  }
  const platform = platformOf(clean);
  if (platform === "other") {
    throw new Error("URL harus berupa profil X (x.com/…) atau TikTok (tiktok.com/@…).");
  }
  let n = Math.round(Number(maxPerCheck));
  if (!Number.isFinite(n) || n < 1) n = MONITOR_MAX_PER_CHECK;
  n = Math.max(1, Math.min(20, n));

  const watcher = {
    id: crypto.randomUUID().slice(0, 8),
    platform, // "x" | "tiktok"
    url: clean,
    label: String(label || "").trim() || defaultLabel(clean, platform),
    enabled: true,
    maxPerCheck: n,
    status: "idle", // idle | checking | error
    lastError: null,
    lastCheckedAt: null,
    lastFoundAt: null,
    lastFoundCount: 0,
    totalDownloaded: 0,
    seen: [], // ID video yang sudah pernah diproses (dedupe)
    createdAt: new Date().toISOString(),
  };
  watchers.unshift(watcher);
  persist();
  return watcher;
}

function defaultLabel(url, platform) {
  const m = url.match(/@([\w.]+)/) || url.match(/(?:x\.com|twitter\.com)\/([\w]+)/i);
  const handle = m ? m[1] : url;
  return `${platform === "x" ? "X" : "TikTok"} · ${handle}`;
}

export function listWatchers() {
  return watchers;
}

export function getWatcher(id) {
  return watchers.find((w) => w.id === id) || null;
}

export function updateWatcher(id, patch) {
  const w = getWatcher(id);
  if (!w) return null;
  Object.assign(w, patch);
  if (Array.isArray(w.seen) && w.seen.length > MAX_SEEN) {
    w.seen = w.seen.slice(-MAX_SEEN);
  }
  persist();
  return w;
}

export function deleteWatcher(id) {
  const before = watchers.length;
  watchers = watchers.filter((w) => w.id !== id);
  if (watchers.length !== before) persist();
}

/** Versi tanpa field besar (seen) untuk dikirim ke client. */
export function publicWatcher(w) {
  if (!w) return null;
  const { seen, ...rest } = w;
  return { ...rest, seenCount: seen?.length ?? 0 };
}
