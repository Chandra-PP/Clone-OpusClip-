import Anthropic from "@anthropic-ai/sdk";
import {
  AI_PROVIDER,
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
} from "../config.js";

/**
 * Helper LLM ringan & provider-agnostic untuk panggilan JSON sekali jalan
 * (mis. menghasilkan daftar tren). Memakai pemilihan provider yang sama dengan
 * pipeline analisis: router lokal / DeepSeek (OpenAI-compatible) atau Claude.
 *
 * Sengaja terpisah dari analyze.js agar tak ada ketergantungan melingkar
 * (analyze -> trends -> llm).
 */

function openaiReady() {
  return Boolean(OPENAI_BASE_URL && OPENAI_MODEL);
}
function deepseekReady() {
  return Boolean(DEEPSEEK_API_KEY && DEEPSEEK_MODEL);
}

/** Provider aktif untuk panggilan LLM generik. "heuristic" = tak ada LLM. */
export function pickLlm() {
  switch (AI_PROVIDER) {
    case "openai":
      return openaiReady() ? "openai" : "heuristic";
    case "deepseek":
      return deepseekReady() ? "deepseek" : "heuristic";
    case "claude":
      return ANTHROPIC_API_KEY ? "claude" : "heuristic";
    case "heuristic":
      return "heuristic";
    default:
      if (openaiReady()) return "openai";
      if (deepseekReady()) return "deepseek";
      if (ANTHROPIC_API_KEY) return "claude";
      return "heuristic";
  }
}

export function llmReady() {
  return pickLlm() !== "heuristic";
}

function configFor(provider) {
  if (provider === "openai") {
    return { baseUrl: OPENAI_BASE_URL, apiKey: OPENAI_API_KEY, model: OPENAI_MODEL, jsonMode: OPENAI_JSON_MODE };
  }
  return { baseUrl: DEEPSEEK_BASE_URL, apiKey: DEEPSEEK_API_KEY, model: DEEPSEEK_MODEL, jsonMode: DEEPSEEK_JSON_MODE };
}

/** Ambil objek JSON pertama dari teks model (toleran code fence & teks pembungkus). */
function extractJson(text) {
  let t = String(text).trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) t = fence[1].trim();
  try {
    return JSON.parse(t);
  } catch {
    const start = t.search(/[[{]/);
    if (start < 0) return null;
    const open = t[start];
    const close = open === "{" ? "}" : "]";
    const end = t.lastIndexOf(close);
    if (end > start) {
      try {
        return JSON.parse(t.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

async function claudeJSON({ system, user, maxTokens }) {
  const client = new Anthropic({ apiKey: ANTHROPIC_API_KEY });
  const res = await client.messages.create({
    model: CLAUDE_MODEL,
    max_tokens: maxTokens,
    system,
    messages: [{ role: "user", content: user }],
  });
  const block = res.content.find((b) => b.type === "text");
  return block ? extractJson(block.text) : null;
}

async function openaiCompatibleJSON({ system, user, maxTokens }, provider) {
  const { baseUrl, apiKey, model, jsonMode } = configFor(provider);
  const headers = { "Content-Type": "application/json" };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  const body = {
    model,
    max_tokens: maxTokens,
    temperature: 0.6,
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
  };
  if (jsonMode) body.response_format = { type: "json_object" };

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20000);
  let res;
  try {
    res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) throw new Error(`LLM ${provider} HTTP ${res.status}`);
  const data = await res.json();
  const content = data?.choices?.[0]?.message?.content;
  return content ? extractJson(content) : null;
}

/**
 * Panggil LLM aktif untuk satu respons JSON. Mengembalikan objek hasil parse,
 * atau null bila tak ada provider / gagal. Pemanggil bertanggung jawab atas fallback.
 */
export async function llmJSON({ system = "", user, maxTokens = 1200 }) {
  const provider = pickLlm();
  if (provider === "heuristic") return null;
  if (provider === "claude") return claudeJSON({ system, user, maxTokens });
  return openaiCompatibleJSON({ system, user, maxTokens }, provider);
}
