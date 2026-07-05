import Anthropic from "@anthropic-ai/sdk";
import { pickProvider } from "./analyze.js";
import {
  ANTHROPIC_API_KEY,
  CLAUDE_MODEL,
  OPENAI_BASE_URL,
  OPENAI_API_KEY,
  OPENAI_MODEL,
  OPENAI_JSON_MODE,
  DEEPSEEK_API_KEY,
  DEEPSEEK_MODEL,
  DEEPSEEK_BASE_URL,
  DEEPSEEK_JSON_MODE,
  FOCUS_MAX_CLIPS,
} from "../config.js";

// Kata kunci gol untuk fallback heuristik (komentar ID/EN).
const GOAL_RE = /(go+a+l|go+l{2,}|\bgol\b|\bgoal\b|menjebol\s+gawang|mencetak\s+gol|\bscores?\b|\bscored\b)/i;
// Jarak minimum antar gol (detik) saat merapikan hasil.
const MIN_GOAL_GAP = 20;

export function transcriptText(transcript) {
  return transcript.segments
    .map((s) => `[${s.start.toFixed(1)}-${s.end.toFixed(1)}] ${s.text}`)
    .join("\n");
}

/** Blok instruksi pengguna untuk disisipkan ke prompt AI (akurasi mengikuti arahannya). */
function instructionBlock(userInstructions) {
  const u = String(userInstructions || "").trim();
  if (!u) return "";
  return `\n=== INSTRUKSI & ANALISA DARI PENGGUNA (PATUHI INI — prioritas tertinggi) ===\n${u.slice(0, 4000)}\n=== AKHIR INSTRUKSI PENGGUNA ===\n`;
}

/**
 * Ambil daftar detik dari teks prompt pengguna. Mendukung format:
 *   hh:mm:ss · mm:ss · "123 detik" / "123s" / "detik 123".
 * Mengembalikan array detik terurut & unik (hasil analisa manual pengguna).
 */
export function parseManualTimestamps(text) {
  if (!text) return [];
  const t = String(text);
  const set = new Set();
  // hh:mm:ss atau mm:ss (jam opsional). Detik & menit kedua 00-59.
  for (const m of t.matchAll(/\b(?:(\d{1,2}):)?(\d{1,2}):([0-5]\d)\b/g)) {
    const h = m[1] ? Number(m[1]) : 0;
    const mm = Number(m[2]);
    const ss = Number(m[3]);
    set.add(h * 3600 + mm * 60 + ss);
  }
  // "123 detik" / "123 s" / "detik 123"
  for (const m of t.matchAll(/\b(\d{2,5})\s*(?:detik|secs?|seconds?|s)\b/gi)) set.add(Number(m[1]));
  for (const m of t.matchAll(/\bdetik\s+(\d{2,5})\b/gi)) set.add(Number(m[1]));
  return [...set].filter((n) => Number.isFinite(n) && n >= 0).sort((a, b) => a - b);
}

/** Ambil JSON dari teks model (toleran code-fence / teks pembungkus). */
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
    throw new Error("Tidak bisa mem-parsing JSON dari respons AI.");
  }
}

function providerCfg(provider) {
  if (provider === "openai") {
    return { baseUrl: OPENAI_BASE_URL, apiKey: OPENAI_API_KEY, model: OPENAI_MODEL, jsonMode: OPENAI_JSON_MODE, label: "router lokal" };
  }
  if (provider === "deepseek") {
    return { baseUrl: DEEPSEEK_BASE_URL, apiKey: DEEPSEEK_API_KEY, model: DEEPSEEK_MODEL, jsonMode: DEEPSEEK_JSON_MODE, label: "DeepSeek" };
  }
  return null;
}

/** Panggilan chat JSON generik ke provider OpenAI-compatible (DeepSeek/router lokal). */
async function chatOpenAICompat(provider, system, userPrompt) {
  const { baseUrl, apiKey, model, jsonMode, label } = providerCfg(provider);
  const headers = { "Content-Type": "application/json" };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  const body = {
    model,
    max_tokens: 4000,
    temperature: 0.2,
    messages: [
      { role: "system", content: system },
      { role: "user", content: userPrompt },
    ],
  };
  if (jsonMode) body.response_format = { type: "json_object" };

  const res = await fetch(`${baseUrl}/chat/completions`, { method: "POST", headers, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`${label} error ${res.status}: ${(await res.text().catch(() => "")).slice(0, 200)}`);
  const data = await res.json();
  const content = data?.choices?.[0]?.message?.content;
  if (!content) throw new Error(`Respons ${label} kosong.`);
  return extractJson(content);
}

async function chatClaude(system, userPrompt) {
  const client = new Anthropic({ apiKey: ANTHROPIC_API_KEY });
  const response = await client.messages.create({
    model: CLAUDE_MODEL,
    max_tokens: 8000,
    system,
    messages: [{ role: "user", content: userPrompt }],
  });
  const textBlock = response.content.find((b) => b.type === "text");
  if (!textBlock) throw new Error("Respons Claude tidak berisi teks.");
  return extractJson(textBlock.text);
}

/** Panggil provider AI teks aktif. Mengembalikan JSON terparse, atau null bila tak ada. */
async function providerChatJSON(system, userPrompt) {
  const provider = pickProvider();
  if (provider === "deepseek" || provider === "openai") return chatOpenAICompat(provider, system, userPrompt);
  if (provider === "claude" && ANTHROPIC_API_KEY) return chatClaude(system, userPrompt);
  return null; // hanya heuristik → tak ada LLM teks
}

const GOAL_PROMPT_RULES = [
  `Untuk tiap gol berikan:`,
  `- t: perkiraan detik saat bola masuk gawang.`,
  `- team: nama tim pencetak (dari judul/komentar) atau "" bila tak jelas.`,
  `- scorer: nama pemain pencetak bila disebut, atau "".`,
  `- description: 1 kalimat ringkas proses gol + selebrasinya, Bahasa Indonesia.`,
  `Aturan: HANYA gol yang benar terjadi — abaikan peluang gagal, replay berulang, intro, dan iklan.`,
  `Bila satu tim tak kebobolan (clean sheet), tetap daftar semua gol tim yang mencetak.`,
  `Urutkan berdasarkan t menaik.`,
];

/** Fallback tanpa AI: cari segmen yang mengandung kata kunci gol. */
export function heuristicGoals(transcript) {
  const out = [];
  for (const s of transcript.segments) {
    if (GOAL_RE.test(s.text)) {
      out.push({ t: s.start, team: null, scorer: null, description: s.text.trim().slice(0, 140) });
    }
  }
  return out;
}

/** Bersihkan: clamp t, urutkan, buang yang terlalu rapat, batasi jumlah. */
export function sanitizeGoals(goals, duration) {
  const cleaned = (goals ?? [])
    .map((g) => ({
      t: Math.max(0, Math.min(duration ?? Infinity, Number(g.t) || 0)),
      team: g.team ? String(g.team).trim() : null,
      scorer: g.scorer ? String(g.scorer).trim() : null,
      description: g.description ? String(g.description).trim() : "",
    }))
    .filter((g) => Number.isFinite(g.t))
    .sort((a, b) => a.t - b.t);

  const deduped = [];
  for (const g of cleaned) {
    if (deduped.every((d) => Math.abs(d.t - g.t) >= MIN_GOAL_GAP)) deduped.push(g);
  }
  return deduped.slice(0, FOCUS_MAX_CLIPS);
}

/**
 * Deteksi gol dari TRANSKRIP komentar (fallback bila Gemini-video tak dipakai/gagal).
 * Mengembalikan { engine, goals, warning? }.
 */
export async function analyzeGoals(transcript, duration, { videoTitle, userInstructions } = {}) {
  const system = "Kamu analis sepak bola teliti. Balas HANYA JSON valid sesuai skema, tanpa teks lain.";
  const prompt = [
    `Judul video: ${videoTitle || "(tidak diketahui)"}.`,
    `Durasi ${Math.round(duration)} detik. Transkrip KOMENTAR dengan timestamp [mulai-akhir] detik di bawah.`,
    `Identifikasi SETIAP GOL yang benar terjadi.`,
    ...GOAL_PROMPT_RULES,
    instructionBlock(userInstructions),
    `Balas JSON: {"goals":[{"t":number,"team":string,"scorer":string,"description":string}]}`,
    ``,
    `TRANSKRIP:`,
    transcriptText(transcript),
  ].join("\n");

  try {
    const parsed = await providerChatJSON(system, prompt);
    if (parsed) {
      const goals = Array.isArray(parsed) ? parsed : parsed.goals;
      return { engine: pickProvider(), goals: sanitizeGoals(goals, duration) };
    }
  } catch (err) {
    return { engine: "heuristic", goals: sanitizeGoals(heuristicGoals(transcript), duration), warning: String(err?.message || err) };
  }
  return { engine: "heuristic", goals: sanitizeGoals(heuristicGoals(transcript), duration) };
}

/**
 * Lengkapi daftar gol (timestamp dari Gemini-video) dengan info dari komentar:
 * tim pencetak, nama pemain, dan deskripsi Bahasa Indonesia. DeepSeek/router teks
 * membaca transkrip di sekitar tiap waktu gol. Bila tak ada LLM teks → kembalikan apa adanya.
 */
export async function enrichGoals(goals, transcript, { videoTitle, userInstructions } = {}) {
  if (!goals?.length) return goals;
  const hasTranscript = transcript?.segments?.length;
  if (!hasTranscript && !userInstructions) return goals; // tak ada sumber info
  const times = goals.map((g, i) => `#${i + 1} t=${Math.round(g.t)}s`).join(", ");
  const system = "Kamu analis sepak bola. Balas HANYA JSON valid, tanpa teks lain.";
  const prompt = [
    `Judul: ${videoTitle || "-"}.`,
    `Daftar WAKTU GOL (detik): ${times}.`,
    `Untuk TIAP waktu gol tentukan: team (tim pencetak), scorer (nama pemain, "" bila tak disebut),`,
    `description (1 kalimat proses gol + selebrasi, Bahasa Indonesia).`,
    `Gunakan instruksi pengguna (bila ada) dan komentar di sekitar waktu gol.`,
    instructionBlock(userInstructions),
    `Balas JSON {"goals":[{"t":number,"team":string,"scorer":string,"description":string}]} dengan t SAMA seperti daftar.`,
    ...(hasTranscript ? ["", `TRANSKRIP [mulai-akhir detik]:`, transcriptText(transcript)] : []),
  ].join("\n");

  try {
    const parsed = await providerChatJSON(system, prompt);
    const enriched = Array.isArray(parsed) ? parsed : parsed?.goals;
    if (!Array.isArray(enriched) || !enriched.length) return goals;
    return goals.map((g) => {
      let best = null;
      for (const e of enriched) {
        if (!Number.isFinite(Number(e.t))) continue;
        if (!best || Math.abs(e.t - g.t) < Math.abs(best.t - g.t)) best = e;
      }
      if (best && Math.abs(best.t - g.t) <= 15) {
        return {
          ...g,
          team: (best.team && String(best.team).trim()) || g.team,
          scorer: (best.scorer && String(best.scorer).trim()) || g.scorer,
          description: (best.description && String(best.description).trim()) || g.description,
        };
      }
      return g;
    });
  } catch {
    return goals; // gagal melengkapi → pakai info gol dari Gemini apa adanya
  }
}
