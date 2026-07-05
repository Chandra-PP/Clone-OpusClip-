import Anthropic from "@anthropic-ai/sdk";
import {
  ANTHROPIC_API_KEY,
  CLAUDE_MODEL,
  AI_PROVIDER,
  OPENAI_BASE_URL,
  OPENAI_API_KEY,
  OPENAI_MODEL,
  OPENAI_JSON_MODE,
  DEEPSEEK_API_KEY,
  DEEPSEEK_MODEL,
  DEEPSEEK_BASE_URL,
  DEEPSEEK_JSON_MODE,
  MAX_CLIPS,
  MIN_CLIP_SECONDS,
  MAX_CLIP_SECONDS,
  VIRAL_LOCALE,
} from "../config.js";
import { getTrends, trendsStatus } from "./trends.js";

const CLIPS_SCHEMA = {
  type: "object",
  properties: {
    clips: {
      type: "array",
      items: {
        type: "object",
        properties: {
          start: { type: "number", description: "Detik mulai klip pada video sumber" },
          end: { type: "number", description: "Detik akhir klip pada video sumber" },
          title: { type: "string", description: "Judul singkat yang clickbait tapi jujur" },
          hook: { type: "string", description: "Kalimat pembuka/hook dari klip" },
          summary: { type: "string", description: "Ringkasan 1-2 kalimat isi klip" },
          virality: { type: "integer", description: "Skor potensi viral 0-100" },
          viralityReason: { type: "string", description: "Alasan singkat skor tersebut" },
          hashtags: { type: "array", items: { type: "string" } },
        },
        required: ["start", "end", "title", "hook", "summary", "virality", "viralityReason", "hashtags"],
        additionalProperties: false,
      },
    },
  },
  required: ["clips"],
  additionalProperties: false,
};

export function claudeStatus() {
  return { ok: Boolean(ANTHROPIC_API_KEY), model: CLAUDE_MODEL };
}

function openaiReady() {
  return Boolean(OPENAI_BASE_URL && OPENAI_MODEL);
}

function deepseekReady() {
  return Boolean(DEEPSEEK_API_KEY && DEEPSEEK_MODEL);
}

/** Tentukan engine yang dipakai berdasarkan AI_PROVIDER + ketersediaan kredensial. */
export function pickProvider() {
  switch (AI_PROVIDER) {
    case "openai":
      return openaiReady() ? "openai" : "heuristic";
    case "deepseek":
      return deepseekReady() ? "deepseek" : "heuristic";
    case "claude":
      return ANTHROPIC_API_KEY ? "claude" : "heuristic";
    case "heuristic":
      return "heuristic";
    default: // "auto": router lokal -> DeepSeek -> Claude -> heuristik
      if (openaiReady()) return "openai";
      if (deepseekReady()) return "deepseek";
      if (ANTHROPIC_API_KEY) return "claude";
      return "heuristic";
  }
}

/** Status semua provider analisis untuk endpoint /api/system. */
export function analysisStatus() {
  return {
    provider: AI_PROVIDER,
    active: pickProvider(),
    claude: { ok: Boolean(ANTHROPIC_API_KEY), model: CLAUDE_MODEL },
    openai: { ok: openaiReady(), baseUrl: OPENAI_BASE_URL || null, model: OPENAI_MODEL || null },
    deepseek: { ok: deepseekReady(), baseUrl: DEEPSEEK_BASE_URL, model: DEEPSEEK_MODEL },
    locale: VIRAL_LOCALE,
    trends: trendsStatus(),
  };
}

function transcriptToText(transcript) {
  return transcript.segments
    .map((s) => `[${s.start.toFixed(1)} - ${s.end.toFixed(1)}] ${s.text}`)
    .join("\n");
}

/** Blok instruksi pengguna untuk disisipkan ke prompt (akurasi mengikuti arahannya). */
function instructionBlock(userInstructions) {
  const u = String(userInstructions || "").trim();
  if (!u) return "";
  return `\n=== INSTRUKSI DARI PENGGUNA (PATUHI INI — prioritas tertinggi) ===\n${u.slice(0, 4000)}\n=== AKHIR INSTRUKSI PENGGUNA ===\n`;
}

/**
 * Blok "Mode Indonesia": mengarahkan AI menilai virality untuk audiens Indonesia
 * (FYP TikTok/Reels/Shorts) dan menulis judul/hashtag bergaya lokal.
 * Disisipkan sebelum instruksi pengguna agar instruksi pengguna tetap menang.
 */
function indonesiaBlock() {
  return [
    ``,
    `=== MODE INDONESIA: optimalkan untuk FYP & trending di Indonesia ===`,
    `Audiens target = penonton Indonesia (TikTok/Reels/Shorts). Saat memilih & menilai momen, UTAMAKAN yang:`,
    `- RELATABLE harian: bikin orang nyeletuk "relate banget / ini gue banget / real sih".`,
    `- EMOSI KUAT: plot twist ("ternyata..."), drama, haru, kesel, ngakak/receh, atau bikin pengen komen/debat.`,
    `- HOOK 3 DETIK: 3 detik pertama langsung nampar — pertanyaan, klaim berani, angka, atau ekspresi/adegan heboh.`,
    `- TOPIK YANG NAIK DI ID: makanan & kuliner, relationship/keluarga, duit/side hustle/harga, kerjaan & gaji,`,
    `  timnas & bola/bulutangkis, selebriti/gosip, mistis/horor, hewan lucu, tips praktis, momen kocak tak sengaja.`,
    `- QUOTABLE: ada satu kalimat yang gampang di-screenshot atau dijadikan caption.`,
    ``,
    `Rubrik skor virality 0-100 (Mode Indonesia):`,
    `- Kekuatan hook 3 detik pertama (35%)`,
    `- Daya relate + pemicu emosi/komentar untuk audiens ID (30%)`,
    `- Retensi/alur sampai akhir (20%)`,
    `- Quotability + nilai konten (15%)`,
    ``,
    `Gaya output (Mode Indonesia):`,
    `- "title": gaya thumbnail/FYP Indonesia — clickbait tapi JUJUR, boleh bahasa gaul wajar`,
    `  (mis. "Ternyata...", "POV:", "Jangan sampai...", "Gak nyangka...").`,
    `- "hook": kutip kalimat paling nampar dari klip.`,
    `- "hashtags" (tanpa '#'): campur tag FYP umum + spesifik topik, mis. fyp, fypシ, masukberanda, viral,`,
    `  ngakak, relatable, ditambah tag topik yang relevan.`,
    `- RAMBU: JANGAN pilih momen yang menyentuh SARA, ujaran kebencian, atau hal sensitif lain.`,
    `=== AKHIR MODE INDONESIA ===`,
  ].join("\n");
}

/**
 * Blok "tren nyata" (Tuas B): daftar topik yang sedang naik di Indonesia hari ini.
 * AI memberi bonus skor untuk klip yang nyambung — tanpa mengarang kaitan yang tak ada.
 */
function trendsBlock(topics) {
  return [
    ``,
    `=== TREN YANG SEDANG NAIK DI INDONESIA (acuan hari ini) ===`,
    topics.map((t, i) => `${i + 1}. ${t}`).join("\n"),
    ``,
    `Beri BONUS skor virality untuk klip yang nyambung dengan salah satu tren di atas`,
    `(topik, tokoh, peristiwa, atau gaya bahasa yang sama), dan sebutkan kaitannya singkat`,
    `di "viralityReason". Bila sebuah klip tak terkait tren mana pun, nilai apa adanya —`,
    `JANGAN mengarang kaitan yang tidak ada.`,
    `=== AKHIR TREN ===`,
  ].join("\n");
}

/** Prompt analisis bersama untuk Claude maupun provider OpenAI-compatible. */
function buildPrompt(
  transcript,
  videoDuration,
  { includeSchema = false, userInstructions = "", locale = VIRAL_LOCALE, trends = [] } = {}
) {
  const indonesia = locale === "id";
  const scoringLine = indonesia
    ? `- Skor virality 0-100 mengikuti rubrik Mode Indonesia di bawah.`
    : `- Skor virality 0-100: hook (40%), alur/retensi (30%), nilai konten (30%).`;
  const styleLine = indonesia
    ? `- Judul, hook, ringkasan, dan hashtag ikut gaya Mode Indonesia di bawah (judul/hashtag boleh Bahasa Indonesia walau videonya bahasa lain); hashtags tanpa tanda '#'.`
    : `- Judul dan ringkasan ikut bahasa video; hashtags tanpa tanda '#'.`;

  const lines = [
    `Kamu adalah editor video shorts profesional (gaya OpusClip). Di bawah ini transkrip sebuah video berdurasi ${Math.round(videoDuration)} detik, dengan timestamp [mulai - akhir] dalam detik.`,
    ``,
    `Pilih ${MAX_CLIPS} momen TERBAIK (boleh lebih sedikit jika materinya kurang) untuk dijadikan klip pendek vertikal:`,
    `- Durasi tiap klip ${MIN_CLIP_SECONDS}-${MAX_CLIP_SECONDS} detik.`,
    `- Klip harus berdiri sendiri: punya hook kuat di awal, alur jelas, dan penutup yang memuaskan.`,
    `- Mulai dan akhiri di batas kalimat (pakai timestamp segmen, jangan memotong kata di tengah).`,
    `- Klip tidak boleh saling tumpang tindih.`,
    scoringLine,
    styleLine,
  ];
  if (indonesia) lines.push(indonesiaBlock());
  if (indonesia && trends.length) lines.push(trendsBlock(trends));
  const instr = instructionBlock(userInstructions);
  if (instr) lines.push(instr);
  if (includeSchema) {
    lines.push(
      ``,
      `Balas HANYA dengan JSON valid (tanpa markdown, tanpa penjelasan) berbentuk:`,
      `{"clips":[{"start":number,"end":number,"title":string,"hook":string,"summary":string,"virality":integer,"viralityReason":string,"hashtags":string[]}]}`,
    );
  }
  lines.push(``, `TRANSKRIP:`, transcriptToText(transcript));
  return lines.join("\n");
}

/**
 * Deteksi momen menarik. Urutan default: router lokal (OpenAI-compatible) -> Claude -> heuristik.
 * Bisa dipaksa lewat AI_PROVIDER di server/.env.
 */
export async function analyzeTranscript(
  transcript,
  videoDuration,
  { userInstructions = "", locale = VIRAL_LOCALE } = {}
) {
  const provider = pickProvider();
  // Tuas B: grounding tren hanya untuk Mode Indonesia; kegagalan ditelan (analisis tetap jalan).
  let trends = [];
  if (locale === "id") {
    try {
      trends = (await getTrends()).topics;
    } catch {
      trends = [];
    }
  }
  if (provider === "openai" || provider === "deepseek") {
    return {
      engine: provider,
      clips: await openaiCompatibleAnalyze(transcript, videoDuration, providerConfig(provider), userInstructions, locale, trends),
    };
  }
  if (provider === "claude") {
    return { engine: "claude", clips: await claudeAnalyze(transcript, videoDuration, userInstructions, locale, trends) };
  }
  return { engine: "heuristic", clips: heuristicAnalyze(transcript, videoDuration) };
}

async function claudeAnalyze(transcript, videoDuration, userInstructions = "", locale = VIRAL_LOCALE, trends = []) {
  const client = new Anthropic({ apiKey: ANTHROPIC_API_KEY });
  const prompt = buildPrompt(transcript, videoDuration, { userInstructions, locale, trends });

  const response = await client.messages.create({
    model: CLAUDE_MODEL,
    max_tokens: 16000,
    thinking: { type: "adaptive" },
    output_config: { format: { type: "json_schema", schema: CLIPS_SCHEMA } },
    messages: [{ role: "user", content: prompt }],
  });

  if (response.stop_reason === "refusal") {
    throw new Error("Claude menolak menganalisis transkrip ini.");
  }

  const textBlock = response.content.find((b) => b.type === "text");
  if (!textBlock) throw new Error("Respons Claude tidak berisi teks.");
  const { clips } = JSON.parse(textBlock.text);
  return sanitizeClips(clips, transcript, videoDuration);
}

/** Konfigurasi tiap provider OpenAI-compatible (router lokal & DeepSeek pakai jalur yang sama). */
function providerConfig(provider) {
  if (provider === "openai") {
    return {
      baseUrl: OPENAI_BASE_URL,
      apiKey: OPENAI_API_KEY,
      model: OPENAI_MODEL,
      jsonMode: OPENAI_JSON_MODE,
      label: "router lokal (9router)",
    };
  }
  if (provider === "deepseek") {
    return {
      baseUrl: DEEPSEEK_BASE_URL,
      apiKey: DEEPSEEK_API_KEY,
      model: DEEPSEEK_MODEL,
      jsonMode: DEEPSEEK_JSON_MODE,
      label: "DeepSeek",
    };
  }
  return null;
}

/**
 * Provider OpenAI-compatible. Dipakai bersama oleh router lokal (9router/Ollama/LM Studio/...)
 * dan DeepSeek. Memakai endpoint POST {baseUrl}/chat/completions.
 */
async function openaiCompatibleAnalyze(transcript, videoDuration, { baseUrl, apiKey, model, jsonMode, label }, userInstructions = "", locale = VIRAL_LOCALE, trends = []) {
  const prompt = buildPrompt(transcript, videoDuration, { includeSchema: true, userInstructions, locale, trends });
  const headers = { "Content-Type": "application/json" };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  const body = {
    model,
    max_tokens: 16000,
    temperature: 0.3,
    messages: [
      {
        role: "system",
        content:
          "Kamu mengembalikan HANYA JSON valid sesuai skema yang diminta pengguna, tanpa teks atau markdown lain.",
      },
      { role: "user", content: prompt },
    ],
  };
  if (jsonMode) body.response_format = { type: "json_object" };

  let res;
  try {
    res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
  } catch (err) {
    throw new Error(`Gagal menghubungi ${label} di ${baseUrl} - pastikan endpoint menyala/terjangkau. (${err.message})`);
  }
  if (!res.ok) {
    const detail = (await res.text().catch(() => "")).slice(0, 300);
    throw new Error(`${label} error ${res.status} dari ${baseUrl}: ${detail}`);
  }

  const data = await res.json();
  const content = data?.choices?.[0]?.message?.content;
  if (!content) throw new Error(`Respons ${label} kosong / format tidak dikenali.`);

  const parsed = extractJson(content);
  const clips = Array.isArray(parsed) ? parsed : parsed?.clips;
  if (!Array.isArray(clips)) throw new Error(`Respons ${label} tidak berisi array 'clips'.`);
  return sanitizeClips(clips, transcript, videoDuration);
}

/** Ambil objek/array JSON dari teks model (toleran terhadap code fence & teks pembungkus). */
function extractJson(text) {
  let t = String(text).trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) t = fence[1].trim();
  try {
    return JSON.parse(t);
  } catch {
    const start = t.search(/[[{]/);
    const open = t[start];
    const close = open === "{" ? "}" : "]";
    const end = t.lastIndexOf(close);
    if (start >= 0 && end > start) return JSON.parse(t.slice(start, end + 1));
    throw new Error("Tidak bisa mem-parsing JSON dari respons provider AI.");
  }
}

/**
 * Fallback tanpa LLM: jendela 30-60 detik di batas segmen,
 * diskor dengan fitur sederhana (pertanyaan, angka, kata pemicu, kepadatan ucapan).
 */
export function heuristicAnalyze(transcript, videoDuration) {
  const segments = transcript.segments;
  const TRIGGERS = /\b(rahasia|secret|amazing|gila|ternyata|tips|trik|trick|cara|how|why|kenapa|mengapa|jangan|never|terbaik|best|worst|uang|money|gratis|free|viral|penting|warning|hati-hati|mistake|kesalahan)\b/i;

  const windows = [];
  for (let i = 0; i < segments.length; i++) {
    let end = i;
    while (end < segments.length && segments[end].end - segments[i].start < MAX_CLIP_SECONDS * 0.8) end++;
    if (end === i) continue;
    const win = segments.slice(i, end);
    const dur = win[win.length - 1].end - win[0].start;
    if (dur < MIN_CLIP_SECONDS) continue;

    const text = win.map((s) => s.text).join(" ");
    const wordCount = text.split(/\s+/).length;
    let score = 50;
    score += Math.min(15, (text.match(/\?/g)?.length ?? 0) * 5);
    score += Math.min(10, (text.match(/!/g)?.length ?? 0) * 3);
    score += Math.min(15, (text.match(/\d+/g)?.length ?? 0) * 2);
    if (TRIGGERS.test(text)) score += 10;
    score += Math.min(10, Math.round((wordCount / dur) * 2)); // kepadatan ucapan
    windows.push({ start: win[0].start, end: win[win.length - 1].end, text, score: Math.min(98, score) });
    i = end - 1; // jendela tidak tumpang tindih
  }

  windows.sort((a, b) => b.score - a.score);
  const picked = windows.slice(0, MAX_CLIPS).sort((a, b) => a.start - b.start);

  const clips = picked.map((w, idx) => ({
    start: w.start,
    end: w.end,
    title: `Momen menarik #${idx + 1}`,
    hook: w.text.split(/(?<=[.!?])\s/)[0]?.slice(0, 120) ?? "",
    summary: w.text.slice(0, 180),
    virality: w.score,
    viralityReason: "Skor heuristik (tanpa AI): pertanyaan, angka, kata pemicu, dan kepadatan ucapan.",
    hashtags: ["shorts", "clips", "viral"],
  }));
  return sanitizeClips(clips, transcript, videoDuration);
}

/** Validasi & rapikan hasil: clamp durasi, snap ke batas segmen, buang yang tumpang tindih. */
function sanitizeClips(clips, transcript, videoDuration) {
  const segments = transcript.segments;
  const snapStart = (t) => {
    let best = segments[0].start;
    for (const s of segments) if (Math.abs(s.start - t) < Math.abs(best - t)) best = s.start;
    return best;
  };
  const snapEnd = (t) => {
    let best = segments[segments.length - 1].end;
    for (const s of segments) if (Math.abs(s.end - t) < Math.abs(best - t)) best = s.end;
    return best;
  };

  const cleaned = [];
  for (const clip of clips ?? []) {
    let start = snapStart(Math.max(0, Number(clip.start) || 0));
    let end = snapEnd(Math.min(videoDuration ?? Infinity, Number(clip.end) || 0));
    if (end - start < MIN_CLIP_SECONDS - 3) continue;
    if (end - start > MAX_CLIP_SECONDS + 10) end = start + MAX_CLIP_SECONDS;
    const overlaps = cleaned.some((c) => start < c.end && end > c.start);
    if (overlaps) continue;
    cleaned.push({
      ...clip,
      start: Math.round(start * 1000) / 1000,
      end: Math.round(end * 1000) / 1000,
      virality: Math.max(0, Math.min(100, Math.round(clip.virality ?? 50))),
      hashtags: (clip.hashtags ?? []).map((h) => String(h).replace(/^#/, "")),
    });
  }
  cleaned.sort((a, b) => b.virality - a.virality);
  return cleaned;
}
