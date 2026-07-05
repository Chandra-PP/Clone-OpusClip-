/**
 * Bangun caption + hashtag siap-posting untuk klip fokus, diturunkan dari judul video.
 * Tidak butuh AI: mengurai nama tim & skor dari judul, lalu menyusun caption menarik.
 */

const STOP_WORDS =
  /\b(full ?time|extended|match|highlights?|cuplikan|babak|leg|matchday|group|grup|final|semifinal|quarterfinal|round|pekan)\b/gi;

function cleanTeam(s) {
  return String(s || "")
    .replace(STOP_WORDS, "")
    .replace(/[|–—_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Ubah nama tim jadi hashtag CamelCase tanpa spasi/aksen, mis. "Côte d'Ivoire" → "CoteDIvoire". */
function toTag(name) {
  if (!name) return null;
  const t = String(name)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "") // buang tanda diakritik
    .replace(/[^A-Za-z0-9 ]/g, "")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join("");
  return t.length >= 2 ? t : null;
}

/** Urai info pertandingan dari judul: { teamA, teamB, score, competition }. */
export function parseMatchInfo(title) {
  const t = String(title || "");
  const TEAM = "[A-Za-zÀ-ÿ.'&\\- ]{2,30}?";
  let teamA = null;
  let teamB = null;
  let score = null;

  const scored = t.match(new RegExp(`(${TEAM})\\s+(\\d+)\\s*[-–]\\s*(\\d+)\\s+(${TEAM})(?=\\s*[|\\-–(]|$)`));
  if (scored) {
    teamA = cleanTeam(scored[1]);
    score = `${scored[2]}-${scored[3]}`;
    teamB = cleanTeam(scored[4]);
  } else {
    const versus = t.match(new RegExp(`(${TEAM})\\s+(?:vs|v|lawan)\\.?\\s+(${TEAM})(?=\\s*[|\\-–(]|$)`, "i"));
    if (versus) {
      teamA = cleanTeam(versus[1]);
      teamB = cleanTeam(versus[2]);
    }
  }

  let competition = null;
  if (/world cup|piala dunia|fifa/i.test(t)) competition = "Piala Dunia 2026";
  else if (/champions league|liga champions|ucl/i.test(t)) competition = "Liga Champions";
  else if (/premier league|liga inggris/i.test(t)) competition = "Premier League";

  return { teamA: teamA || null, teamB: teamB || null, score, competition };
}

/**
 * Hasilkan { title, caption, hashtags } untuk satu klip.
 * `index`/`total` dipakai agar tiap klip dari satu pertandingan punya variasi caption.
 */
export function buildFocusCaption(videoTitle, index = 0, total = 1, goal = null) {
  // Jangan pernah menampilkan URL mentah sebagai judul (mis. bila fetchMetadata gagal).
  const looksLikeUrl = /^https?:\/\//i.test(String(videoTitle || "").trim());
  const safeTitle = looksLikeUrl ? "" : String(videoTitle || "").trim();

  const { teamA, teamB, score, competition } = parseMatchInfo(safeTitle);
  const match = teamA && teamB ? `${teamA} vs ${teamB}` : (safeTitle || "Highlight Sepak Bola").slice(0, 60);
  const scoreStr = score ? ` (${score})` : "";
  const comp = competition || "Highlight Sepak Bola";
  const momentLabel = total > 1 ? `Momen #${index + 1}` : "Highlight";

  // Info gol dari analisa AI (opsional): tim pencetak, pemain, deskripsi proses+selebrasi.
  const scoringTeam = goal?.team || null;
  const scorer = goal?.scorer || null;
  const desc = goal?.description || null;

  const hooks = [
    `⚽🔥 ${match}${scoreStr} — ${comp}`,
    `🚨 GOOOL! ${match}${scoreStr} 🤯`,
    `🤩 Momen gila ${match}! ${comp}`,
    `🔥 Nggak boleh dilewatkan — ${match}${scoreStr}`,
  ];
  const bodies =
    total > 1
      ? [
          `Salah satu dari ${total} momen panas di laga ini 🔥 Siapa jagoanmu? 👇`,
          `Gol & aksi terbaik pertandingan ini ⚽ Tonton sampai habis! 👇`,
          `Drama belum selesai 😮‍💨 Komen pendukung siapa kamu di bawah! 👇`,
        ]
      : [`Momen paling panas di laga ini 🔥 Tonton sampai habis! 👇`];

  // Bila ada info gol AI, pakai hook & body berbasis gol (lebih akurat & menarik).
  const hook = scoringTeam
    ? `🚨 GOOOL! ${scoringTeam}${scorer ? ` — ${scorer}` : ""}${scoreStr} ⚽🔥`
    : hooks[index % hooks.length];
  const body = desc || bodies[index % bodies.length];
  const caption = `${hook}\n${body}`;

  const base = [
    "PialaDunia2026",
    "WorldCup2026",
    "FIFAWorldCup",
    "Sepakbola",
    "Football",
    "Goal",
    "Highlights",
    "Shorts",
    "Reels",
    "FYP",
    "Viral",
  ];
  const teamTags = [toTag(scoringTeam), toTag(scorer), toTag(teamA), toTag(teamB)].filter(Boolean);
  const hashtags = [...new Set([...teamTags, ...base])].slice(0, 15);

  // Bila AI tahu tim pencetak, sertakan di judul kartu.
  const titleLead = scoringTeam ? `${scoringTeam}${scorer ? ` (${scorer})` : ""} cetak gol` : `${match}${scoreStr}`;

  return {
    title: `${titleLead} — ${momentLabel}`,
    caption,
    hashtags,
  };
}
