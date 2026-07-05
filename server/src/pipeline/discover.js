import { createRequire } from "node:module";
import { run } from "../lib/exec.js";
import { cookieArgsForUrl } from "./download.js";

const require = createRequire(import.meta.url);
const { YOUTUBE_DL_PATH } = require("youtube-dl-exec/src/constants.js");

/**
 * Ambil daftar video TERBARU dari sebuah URL akun (profil X/TikTok, atau channel
 * lain yang didukung yt-dlp) TANPA mengunduh apa pun.
 *
 * Memakai --flat-playlist + --dump-json sehingga yt-dlp hanya mengenumerasi entri
 * playlist/timeline secara ringan. --playlist-end membatasi agar tidak menyusuri
 * seluruh profil (bisa ribuan video).
 *
 * Mengembalikan array { id, url, title } dari yang terbaru ke terlama.
 * `id` dipakai sebagai kunci dedupe; `url` adalah link video yang bisa diunduh.
 */
export async function discoverRecent(accountUrl, limit = 3) {
  const end = Math.max(1, Math.min(20, Math.round(limit)));
  const args = [
    accountUrl,
    "--flat-playlist",
    "--dump-json",
    "--playlist-end", String(end),
    "--no-warnings",
    // Lewati entri yang gagal di-extract agar satu video bermasalah tak menggagalkan semua.
    "--ignore-errors",
    ...cookieArgsForUrl(accountUrl),
  ];

  const { stdout } = await run(YOUTUBE_DL_PATH, args, { timeoutMs: 120000 });

  const entries = [];
  for (const line of stdout.split(/\r?\n/)) {
    const t = line.trim();
    if (!t.startsWith("{")) continue;
    let j;
    try {
      j = JSON.parse(t);
    } catch {
      continue;
    }
    const id = j.id != null ? String(j.id) : null;
    const url = pickUrl(j);
    if (id && url) entries.push({ id, url, title: j.title || null });
  }
  return entries;
}

/** Pilih URL video yang bisa diunduh dari entri flat-playlist. */
function pickUrl(j) {
  if (typeof j.webpage_url === "string" && /^https?:\/\//i.test(j.webpage_url)) return j.webpage_url;
  if (typeof j.url === "string" && /^https?:\/\//i.test(j.url)) return j.url;
  return null;
}
