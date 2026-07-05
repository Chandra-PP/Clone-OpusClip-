import {
  TRENDS_ENABLED,
  TRENDS_REGION,
  TRENDS_TTL_MINUTES,
  TRENDS_MAX_ITEMS,
  YOUTUBE_API_KEY,
  TRENDS_AI,
} from "../config.js";
import { llmJSON, llmReady } from "../lib/llm.js";

/**
 * Tren nyata untuk grounding skor virality (Tuas B).
 *
 * Mengumpulkan topik yang SEDANG NAIK di sebuah region (default Indonesia) dari:
 *   1. Google Trends — RSS "trending now"/"daily" (TANPA API key).
 *   2. YouTube Trending — Data API v3 chart=mostPopular (BUTUH YOUTUBE_API_KEY).
 *
 * Hasil di-cache (TTL) supaya tak memanggil sumber tiap analisis. Semua kegagalan
 * ditelan: bila tak ada satu pun sumber berhasil, kembalikan daftar kosong sehingga
 * pipeline analisis tetap jalan tanpa blok tren.
 */

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36";

let cache = null; // { topics, sources, fetchedAt }

/** fetch dengan timeout agar satu sumber lambat tak menggantung pipeline. */
async function fetchWithTimeout(url, opts = {}, ms = 8000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...opts, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

/** Bersihkan CDATA, entitas HTML, dan rapikan spasi. */
function clean(s) {
  return String(s)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

/** Ambil <title> dari tiap <item> pada RSS (abaikan <title> channel). */
function parseRssItemTitles(xml) {
  const titles = [];
  const items = String(xml).match(/<item\b[\s\S]*?<\/item>/gi) || [];
  for (const item of items) {
    const m = item.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
    if (m) {
      const t = clean(m[1]);
      if (t) titles.push(t);
    }
  }
  return titles;
}

/** Google Trends — coba endpoint "trending now" lalu fallback ke "daily". */
async function fetchGoogleTrends(region) {
  const urls = [
    `https://trends.google.com/trending/rss?geo=${encodeURIComponent(region)}`,
    `https://trends.google.com/trends/trendingsearches/daily/rss?geo=${encodeURIComponent(region)}`,
  ];
  for (const url of urls) {
    try {
      const res = await fetchWithTimeout(url, { headers: { "User-Agent": UA } });
      if (!res.ok) continue;
      const xml = await res.text();
      const titles = parseRssItemTitles(xml);
      if (titles.length) return titles;
    } catch {
      // coba endpoint berikutnya
    }
  }
  return [];
}

/** YouTube Trending via Data API v3 (opsional, butuh key). Ambil judul video populer. */
async function fetchYouTubeTrending(region) {
  if (!YOUTUBE_API_KEY) return [];
  const params = new URLSearchParams({
    part: "snippet",
    chart: "mostPopular",
    regionCode: region,
    maxResults: "25",
    key: YOUTUBE_API_KEY,
  });
  try {
    const res = await fetchWithTimeout(
      `https://www.googleapis.com/youtube/v3/videos?${params}`
    );
    if (!res.ok) return [];
    const data = await res.json();
    return (data.items || [])
      .map((it) => clean(it?.snippet?.title || ""))
      .filter(Boolean);
  } catch {
    return [];
  }
}

/**
 * Sumber tren via AI (tanpa key sosmed). Meminta provider AI aktif memperluas
 * tren Google Trends menjadi topik & hashtag yang sedang naik di TikTok/Reels/Shorts
 * Indonesia. Di-ground ke `seed` (Google Trends) agar tidak mengarang sepenuhnya.
 * Mengembalikan array string ("topik" + "#hashtag"); [] bila tak ada provider/gagal.
 */
async function fetchAiTrends(region, seed) {
  if (!TRENDS_AI || !llmReady()) return [];
  const seedText = seed.length ? seed.slice(0, 20).join(", ") : "(tidak ada data Google Trends)";
  const user = [
    `Topik yang sedang naik di Google Trends (${region}) hari ini: ${seedText}.`,
    ``,
    `Tugas: perluas menjadi daftar TOPIK/ANGLE yang sedang atau berpotensi viral di`,
    `TikTok/Reels/Shorts ${region === "ID" ? "Indonesia" : region} SEKARANG, plus hashtag yang relevan.`,
    `Gunakan pengetahuanmu tentang pola konten FYP (humor receh, drama, relationship, kuliner,`,
    `mistis, olahraga, selebriti, dll) dan kaitkan dengan tren di atas bila relevan. Jangan mengarang`,
    `peristiwa spesifik yang belum tentu terjadi — fokus pada tema/angle & format yang lagi rame.`,
    ``,
    `Balas HANYA JSON: {"topics": string[], "hashtags": string[]}`,
    `- topics: 8-15 frasa singkat (tema/angle).`,
    `- hashtags: 8-15 hashtag tanpa tanda '#'.`,
  ].join("\n");

  try {
    const data = await llmJSON({
      system: "Kamu pakar konten viral media sosial Indonesia. Jawab HANYA JSON valid.",
      user,
      maxTokens: 900,
    });
    if (!data) return [];
    const topics = Array.isArray(data.topics) ? data.topics.map((t) => clean(t)).filter(Boolean) : [];
    const tags = Array.isArray(data.hashtags)
      ? data.hashtags.map((t) => "#" + clean(t).replace(/^#/, "").replace(/\s+/g, "")).filter((t) => t.length > 1)
      : [];
    return [...topics, ...tags];
  } catch {
    return [];
  }
}

/** Dedupe case-insensitive sambil mempertahankan urutan kemunculan. */
function dedupe(list) {
  const seen = new Set();
  const out = [];
  for (const t of list) {
    const key = t.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(t);
  }
  return out;
}

/**
 * Daftar tren Indonesia (atau TRENDS_REGION) yang sudah di-cache.
 * Mengembalikan { topics: string[], sources: string[], fetchedAt: string|null }.
 */
export async function getTrends() {
  if (!TRENDS_ENABLED) return { topics: [], sources: [], fetchedAt: null };

  const fresh =
    cache && Date.now() - new Date(cache.fetchedAt).getTime() < TRENDS_TTL_MINUTES * 60_000;
  if (fresh) return cache;

  const region = TRENDS_REGION;
  const [google, youtube] = await Promise.all([
    fetchGoogleTrends(region),
    fetchYouTubeTrending(region),
  ]);
  // Sumber AI diground ke Google Trends, jadi dijalankan setelahnya.
  const ai = await fetchAiTrends(region, google);

  const sources = [];
  if (google.length) sources.push("Google Trends");
  if (youtube.length) sources.push("YouTube Trending");
  if (ai.length) sources.push("AI (tren sosmed)");

  // Selang-seling agar tiap sumber terwakili, lalu dedupe & potong.
  const merged = [];
  for (let i = 0; i < Math.max(google.length, youtube.length, ai.length); i++) {
    if (google[i]) merged.push(google[i]);
    if (youtube[i]) merged.push(youtube[i]);
    if (ai[i]) merged.push(ai[i]);
  }
  const topics = dedupe(merged).slice(0, TRENDS_MAX_ITEMS);

  // Jika semua sumber gagal, jangan timpa cache lama yang masih berguna.
  if (!topics.length && cache) return cache;

  cache = { topics, sources, fetchedAt: new Date().toISOString() };
  return cache;
}

/** Status ringkas untuk endpoint /api/system. */
export function trendsStatus() {
  return {
    enabled: TRENDS_ENABLED,
    region: TRENDS_REGION,
    youtubeKey: Boolean(YOUTUBE_API_KEY),
    ai: TRENDS_AI && llmReady(),
    ttlMinutes: TRENDS_TTL_MINUTES,
    cached: cache
      ? { count: cache.topics.length, sources: cache.sources, fetchedAt: cache.fetchedAt }
      : null,
  };
}
