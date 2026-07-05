import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import youtubedl from "youtube-dl-exec";
import ffmpegPath from "ffmpeg-static";
import { run } from "../lib/exec.js";
import {
  X_COOKIES_FILE,
  TIKTOK_COOKIES_FILE,
  YTDLP_COOKIES_FROM_BROWSER,
} from "../config.js";

const require = createRequire(import.meta.url);
// Biner yt-dlp yang dibundel youtube-dl-exec. Dipanggil langsung lewat run() (shell:false)
// agar path berisi spasi (mis. "Project-Web Clipper") tidak pecah jadi argumen ganda.
const { YOUTUBE_DL_PATH } = require("youtube-dl-exec/src/constants.js");

/** Deteksi platform dari URL agar bisa memilih sumber cookies yang tepat. */
export function platformOf(url) {
  const u = String(url).toLowerCase();
  if (/(^|\.)x\.com|(^|\.)twitter\.com/.test(u)) return "x";
  if (/(^|\.)tiktok\.com/.test(u)) return "tiktok";
  return "other";
}

/**
 * Argumen cookies (array) untuk yt-dlp berdasarkan platform URL.
 * X butuh login; TikTok opsional. Diutamakan file cookies, lalu baca dari browser.
 * Dipakai oleh pemanggilan run() langsung (download, rekam live, penemuan klip).
 */
export function cookieArgsForUrl(url) {
  const platform = platformOf(url);
  const file = platform === "x" ? X_COOKIES_FILE : platform === "tiktok" ? TIKTOK_COOKIES_FILE : "";
  if (file) return ["--cookies", file];
  if (YTDLP_COOKIES_FROM_BROWSER) return ["--cookies-from-browser", YTDLP_COOKIES_FROM_BROWSER];
  return [];
}

/** Versi opsi (object) untuk pemanggilan lewat wrapper youtube-dl-exec (fetchMetadata). */
function cookieOptsForUrl(url) {
  const platform = platformOf(url);
  const file = platform === "x" ? X_COOKIES_FILE : platform === "tiktok" ? TIKTOK_COOKIES_FILE : "";
  if (file) return { cookies: file };
  if (YTDLP_COOKIES_FROM_BROWSER) return { cookiesFromBrowser: YTDLP_COOKIES_FROM_BROWSER };
  return {};
}

/**
 * Ambil metadata video (judul, durasi) tanpa mengunduh.
 */
export async function fetchMetadata(url) {
  const info = await youtubedl(url, {
    dumpSingleJson: true,
    noPlaylist: true,
    noWarnings: true,
    ...cookieOptsForUrl(url),
  });
  return {
    title: info.title || url,
    duration: info.duration || null,
    uploader: info.uploader || null,
    extractor: info.extractor_key || null,
    isLive: Boolean(info.is_live),
  };
}

const YOUTUBE_RE = /(?:^|\.)(youtube\.com|youtu\.be)/i;

/** Hapus sisa file source.* (termasuk fragmen/.part) sebelum percobaan unduh ulang. */
function cleanSourceFiles(dir) {
  for (const f of safeReaddir(dir)) {
    if (f.startsWith("source.")) fs.rmSync(path.join(dir, f), { force: true });
  }
}

function safeReaddir(dir) {
  try {
    return fs.readdirSync(dir);
  } catch {
    return [];
  }
}

/**
 * Unduh video (YouTube, Twitch VOD, dan platform lain yang didukung yt-dlp)
 * ke <dir>/source.mp4. onProgress menerima angka 0-100.
 *
 * YouTube (pertengahan 2026) kadang menolak unduhan stream dengan HTTP 403 untuk
 * "player client" tertentu (proteksi anti-bot). Karena itu kita coba client default
 * dulu, lalu fallback ke kombinasi client lain (android/ios) bila gagal 403.
 */
export async function downloadVideo(url, dir, onProgress) {
  const output = path.join(dir, "source.%(ext)s");
  // Catatan TikTok: yt-dlp secara default mengambil sumber TANPA watermark, jadi tak
  // perlu flag khusus. Untuk X, cookies (lihat cookieArgsForUrl) biasanya wajib.
  const baseArgs = [
    url,
    "--output", output,
    "--format", "bv*[height<=1080][ext=mp4]+ba[ext=m4a]/bv*[height<=1080]+ba/b[height<=1080]/b",
    "--merge-output-format", "mp4",
    "--no-playlist",
    "--no-warnings",
    "--newline",
    // Tahan terhadap gangguan jaringan / throttle sesaat.
    "--retries", "5",
    "--fragment-retries", "10",
    "--extractor-retries", "3",
    "--ffmpeg-location", ffmpegPath,
    ...cookieArgsForUrl(url),
  ];

  const onLine = (line) => {
    if (!onProgress) return;
    // contoh baris: [download]  42.3% of 120.5MiB at 3.2MiB/s ETA 00:23
    const m = line.match(/\[download\]\s+(\d{1,3}(?:\.\d+)?)%/);
    if (m) {
      const pct = parseFloat(m[1]);
      if (!Number.isNaN(pct)) onProgress(pct);
    }
  };

  // Hanya YouTube yang perlu rangkaian fallback client; situs lain cukup sekali.
  const clientAttempts = YOUTUBE_RE.test(url)
    ? [null, "youtube:player_client=android,ios", "youtube:player_client=default,ios,android"]
    : [null];

  let lastErr;
  for (const clientArg of clientAttempts) {
    cleanSourceFiles(dir);
    const args = clientArg ? [...baseArgs, "--extractor-args", clientArg] : baseArgs;
    try {
      await run(YOUTUBE_DL_PATH, args, { onLine });
      return resolveSourceFile(dir);
    } catch (err) {
      lastErr = err;
      // Hanya coba client lain bila kegagalannya berbau 403/format (bukan video
      // privat/unavailable/diblokir wilayah — itu tak akan tertolong ganti client).
      if (!/403|forbidden|unable to download|fragment|requested format|no video formats/i.test(String(err?.message || err))) {
        break;
      }
    }
  }

  // Semua percobaan gagal. Untuk YouTube 403 yang membandel, beri petunjuk solusi.
  if (YOUTUBE_RE.test(url) && /403|forbidden/i.test(String(lastErr?.message || lastErr))) {
    throw new Error(
      "YouTube menolak unduhan video ini (HTTP 403) walau sudah dicoba beberapa player client. " +
        "Coba: (1) set YTDLP_COOKIES_FROM_BROWSER=chrome|edge|firefox|brave di server/.env agar yt-dlp " +
        "memakai cookies login Anda, atau (2) unduh video manual lalu pakai opsi Upload file. " +
        `Detail: ${String(lastErr?.message || lastErr).slice(-200)}`
    );
  }
  throw lastErr;
}

/**
 * Rekam jendela waktu tetap dari sebuah livestream yang sedang berjalan.
 *
 * Berbeda dengan downloadVideo() yang menunggu file selesai (mustahil untuk
 * stream yang masih on-air), fungsi ini memakai downloader ffmpeg milik yt-dlp
 * dengan opsi input `-t <detik>` sehingga ffmpeg berhenti membaca setelah
 * `seconds` detik terlewati — menghasilkan file berdurasi pasti dari titik live
 * saat ini. Karena sumbernya live, perekaman berjalan real-time: merekam N menit
 * memakan waktu sekitar N menit.
 *
 * onProgress menerima angka 0-100 berdasarkan posisi waktu rekaman / target.
 */
export async function recordLiveStream(url, dir, seconds, onProgress) {
  const target = Math.max(5, Math.round(seconds));
  const output = path.join(dir, "source.%(ext)s");
  const args = [
    url,
    "--output", output,
    // Utamakan varian yang sudah ter-mux (cukup satu proses ffmpeg); bila live
    // hanya menyediakan stream terpisah, fallback ke gabung video+audio supaya
    // hasil rekaman tetap berisi suara (dibutuhkan untuk transkripsi).
    "--format", "best[height<=1080]/bv*[height<=1080]+ba/b",
    "--merge-output-format", "mp4",
    "--no-playlist",
    "--no-warnings",
    "--newline",
    "--no-part",
    // Rekam dari titik live sekarang, bukan dari awal stream.
    "--no-live-from-start",
    // Pakai ffmpeg sebagai downloader dan batasi durasi baca lewat opsi input -t.
    "--downloader", "ffmpeg",
    "--downloader-args", `ffmpeg_i:-t ${target}`,
    // Pastikan kontainer akhir mp4 (banyak live memakai mpegts).
    "--remux-video", "mp4",
    "--ffmpeg-location", ffmpegPath,
    ...cookieArgsForUrl(url),
  ];

  await run(YOUTUBE_DL_PATH, args, {
    onLine: (line) => {
      if (!onProgress) return;
      // ffmpeg menulis progres real-time: frame=... time=00:01:23.45 ...
      const m = line.match(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/);
      if (m) {
        const elapsed = +m[1] * 3600 + +m[2] * 60 + +m[3];
        onProgress(Math.min(99, (elapsed / target) * 100));
      }
    },
  });

  return resolveSourceFile(dir);
}

/**
 * Kembalikan path file sumber hasil unduhan. Utamakan source.mp4; bila yt-dlp
 * menyimpan dengan ekstensi lain (mis. .mkv/.ts), rename ke source.mp4 agar
 * sisa pipeline (ffmpeg/ffprobe baca by-content) tetap konsisten.
 */
function resolveSourceFile(dir) {
  const mp4 = path.join(dir, "source.mp4");
  if (fs.existsSync(mp4)) return mp4;
  const alt = fs
    .readdirSync(dir)
    .find((f) => f.startsWith("source.") && !f.endsWith(".part"));
  if (alt) {
    fs.renameSync(path.join(dir, alt), mp4);
    return mp4;
  }
  return mp4;
}
