import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CAPTION_FONT_SIZE, CAPTION_UPPERCASE, CAPTION_COLORS } from "../config.js";

/**
 * Generator subtitle ASS bergaya OpusClip:
 * - font tebal (Montserrat ExtraBold, dibundel) + outline hitam tebal
 * - teks kapital, baris pendek di tengah-bawah
 * - kata aktif di-highlight dengan warna yang bergilir per baris
 *   dan animasi "pop" (membesar sesaat)
 * Teknik: satu event Dialogue per kata - seluruh baris dirender,
 * hanya kata aktif yang diberi override warna + animasi.
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const FONT_FILE = path.join(__dirname, "..", "..", "assets", "fonts", "Montserrat-ExtraBold.ttf");
const FONT_NAME = fs.existsSync(FONT_FILE) ? "Montserrat ExtraBold" : "Arial Black";

const MAX_WORDS_PER_LINE = 4;
const MAX_CHARS_PER_LINE = 22;
const POP_SCALE = 115; // % ukuran kata aktif saat animasi pop
const POP_MS = 140; // durasi animasi pop

/** "FFD400" (RGB hex) -> "00D4FF" (BBGGRR untuk tag override ASS). */
function hexToAss(rgb) {
  const clean = rgb.replace(/^#/, "").padEnd(6, "0");
  const r = clean.slice(0, 2);
  const g = clean.slice(2, 4);
  const b = clean.slice(4, 6);
  return `${b}${g}${r}`.toUpperCase();
}

const HIGHLIGHTS = CAPTION_COLORS.map(hexToAss);

function toAssTime(seconds) {
  const t = Math.max(0, seconds);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = Math.floor(t % 60);
  const cs = Math.floor((t % 1) * 100);
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
}

function escapeAss(text) {
  const clean = text.replace(/[{}]/g, "").replace(/\r?\n/g, " ").trim();
  return CAPTION_UPPERCASE ? clean.toUpperCase() : clean;
}

/** Kumpulkan semua kata dalam rentang [start, end] dari transkrip, offset ke waktu klip. */
export function wordsInRange(transcript, start, end) {
  const words = [];
  for (const seg of transcript.segments) {
    if (seg.end <= start || seg.start >= end) continue;
    for (const w of seg.words ?? []) {
      const mid = (w.start + w.end) / 2;
      if (mid < start || mid > end) continue;
      words.push({
        start: Math.max(0, w.start - start),
        end: Math.max(0.05, w.end - start),
        text: escapeAss(w.word),
      });
    }
    // Segmen tanpa word timestamps: pecah merata
    if (!seg.words?.length && seg.text) {
      const tokens = seg.text.split(/\s+/).filter(Boolean);
      const segStart = Math.max(seg.start, start);
      const segEnd = Math.min(seg.end, end);
      const step = (segEnd - segStart) / Math.max(1, tokens.length);
      tokens.forEach((tok, i) => {
        words.push({
          start: segStart + i * step - start,
          end: segStart + (i + 1) * step - start,
          text: escapeAss(tok),
        });
      });
    }
  }
  return words.filter((w) => w.text).sort((a, b) => a.start - b.start);
}

function groupIntoLines(words) {
  const lines = [];
  let current = [];
  let chars = 0;
  for (const w of words) {
    const prev = current[current.length - 1];
    const gap = prev ? w.start - prev.end : 0;
    if (
      current.length >= MAX_WORDS_PER_LINE ||
      chars + w.text.length > MAX_CHARS_PER_LINE ||
      gap > 1.2 // jeda panjang = baris baru
    ) {
      if (current.length) lines.push(current);
      current = [];
      chars = 0;
    }
    current.push(w);
    chars += w.text.length + 1;
  }
  if (current.length) lines.push(current);
  return lines;
}

/** Hasilkan isi file .ass untuk satu klip (waktu relatif terhadap awal klip). */
export function buildAss(transcript, clipStart, clipEnd) {
  const words = wordsInRange(transcript, clipStart, clipEnd);
  const lines = groupIntoLines(words);

  const events = [];
  lines.forEach((line, lineIndex) => {
    const highlight = HIGHLIGHTS[lineIndex % HIGHLIGHTS.length] || "00D4FF";
    const lineEnd = line[line.length - 1].end;
    for (let i = 0; i < line.length; i++) {
      const word = line[i];
      // tampil sampai kata berikutnya mulai, agar tidak berkedip saat jeda kecil
      const showUntil = i < line.length - 1 ? line[i + 1].start : lineEnd;
      if (showUntil - word.start < 0.04) continue;
      const fade = i === 0 ? "{\\fad(120,0)}" : "";
      const text = line
        .map((w, j) =>
          j === i
            ? `{\\1c&H${highlight}&\\t(0,${POP_MS},\\fscx${POP_SCALE}\\fscy${POP_SCALE})}${w.text}{\\r}`
            : w.text
        )
        .join(" ");
      events.push(
        `Dialogue: 0,${toAssTime(word.start)},${toAssTime(showUntil)},Clip,,0,0,0,,${fade}${text}`
      );
    }
  });

  return [
    "[Script Info]",
    "ScriptType: v4.00+",
    "PlayResX: 1080",
    "PlayResY: 1920",
    "WrapStyle: 2",
    "ScaledBorderAndShadow: yes",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    `Style: Clip,${FONT_NAME},${CAPTION_FONT_SIZE},&H00FFFFFF,&H00FFFFFF,&H00000000,&H96000000,-1,0,0,0,100,100,1,0,1,8,3,2,60,60,580,1`,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ...events,
    "",
  ].join("\r\n");
}
