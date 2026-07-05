import {
  listWatchers,
  getWatcher,
  updateWatcher,
} from "../lib/watchers.js";
import { updateProject, createProject } from "../lib/store.js";
import { discoverRecent } from "./discover.js";
import { enqueue } from "./run.js";
import { MONITOR_AUTOSTART, MONITOR_INTERVAL_MINUTES } from "../config.js";

let timer = null;
let cycleRunning = false;

/**
 * Periksa satu akun: temukan klip terbaru, lewati yang sudah pernah diproses,
 * lalu buat project + masukkan antrian pipeline untuk tiap klip baru.
 * Mengembalikan { created, ids } atau melempar error (juga dicatat di watcher).
 */
export async function checkWatcher(id) {
  const w = getWatcher(id);
  if (!w) throw new Error("Watcher tidak ditemukan.");

  updateWatcher(id, { status: "checking", lastError: null });
  try {
    const entries = await discoverRecent(w.url, w.maxPerCheck);
    const seen = new Set(w.seen || []);

    // entries datang terbaru→terlama; balik agar klip lama diproses lebih dulu
    // sehingga urutan project di dashboard kronologis.
    const fresh = entries.filter((e) => !seen.has(e.id)).reverse();

    const ids = [];
    for (const e of fresh) {
      const project = createProject({
        sourceType: "url",
        sourceUrl: e.url,
        title: e.title || w.label,
      });
      // Tandai asal-usul agar bisa ditelusuri (createProject mengabaikan field tak dikenal,
      // jadi kita set lewat updateProject yang memakai Object.assign).
      updateProject(project.id, {
        origin: "monitor",
        watcherId: w.id,
        platform: w.platform,
      });
      enqueue(project.id);
      seen.add(e.id);
      ids.push(project.id);
    }

    updateWatcher(id, {
      status: "idle",
      lastCheckedAt: new Date().toISOString(),
      lastFoundCount: ids.length,
      lastFoundAt: ids.length ? new Date().toISOString() : w.lastFoundAt,
      totalDownloaded: (w.totalDownloaded || 0) + ids.length,
      seen: [...seen],
    });

    if (ids.length) {
      console.log(`[monitor] ${w.label}: ${ids.length} klip baru → antrian pipeline`);
    }
    return { created: ids.length, ids };
  } catch (err) {
    const message = String(err?.message || err);
    updateWatcher(id, {
      status: "error",
      lastCheckedAt: new Date().toISOString(),
      lastError: message,
    });
    console.error(`[monitor] ${w.label}: gagal memeriksa — ${message}`);
    throw err;
  }
}

/** Periksa semua watcher yang aktif, satu per satu (hindari beban berlebih). */
export async function checkAll() {
  if (cycleRunning) return { skipped: true };
  cycleRunning = true;
  let total = 0;
  try {
    for (const w of listWatchers()) {
      if (!w.enabled) continue;
      try {
        const { created } = await checkWatcher(w.id);
        total += created;
      } catch {
        // error sudah dicatat di watcher; lanjut ke akun berikutnya
      }
    }
  } finally {
    cycleRunning = false;
  }
  return { created: total };
}

/** Jalankan penjadwal berkala. Aman dipanggil sekali saat server start. */
export function startMonitor() {
  if (!MONITOR_AUTOSTART || timer) return;
  const ms = MONITOR_INTERVAL_MINUTES * 60 * 1000;
  timer = setInterval(() => {
    checkAll().catch((e) => console.error("[monitor] siklus gagal:", e));
  }, ms);
  // Jangan menahan proses Node tetap hidup hanya demi timer.
  if (typeof timer.unref === "function") timer.unref();
  // Pemeriksaan pertama sesaat setelah server siap.
  setTimeout(() => {
    checkAll().catch((e) => console.error("[monitor] siklus awal gagal:", e));
  }, 8000);
  console.log(
    `[monitor] Auto-pantau aktif: cek tiap ${MONITOR_INTERVAL_MINUTES} menit ` +
      `(${listWatchers().filter((w) => w.enabled).length} akun aktif).`
  );
}
