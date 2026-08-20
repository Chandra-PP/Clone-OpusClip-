import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

dotenv.config({ path: path.join(__dirname, "..", ".env") });

export const SERVER_ROOT = path.join(__dirname, "..");
export const STORAGE_DIR = process.env.STORAGE_DIR || path.join(SERVER_ROOT, "storage");
export const PROJECTS_DIR = path.join(STORAGE_DIR, "projects");
export const UPLOADS_DIR = path.join(STORAGE_DIR, "uploads");
export const SESSIONS_DIR = path.join(STORAGE_DIR, "sessions");

export const PORT = Number(process.env.PORT || 4000);

export const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || "";
export const CLAUDE_MODEL = process.env.CLAUDE_MODEL || "claude-opus-4-8";

// Pemilihan provider analisis AI: "auto" | "claude" | "openai" | "heuristic".
// "auto" = utamakan router lokal (OpenAI-compatible) bila ada, lalu Claude, lalu heuristik.
export const AI_PROVIDER = (process.env.AI_PROVIDER || "auto").toLowerCase();

// Provider OpenAI-compatible (router lokal di PC Anda: 9router, Ollama, LM Studio, LocalAI, OpenRouter, dll).
// Arahkan base URL ke endpoint router Anda (harus berakhiran /v1), mis. http://localhost:5555/v1
export const OPENAI_BASE_URL = (process.env.OPENAI_BASE_URL || "").trim().replace(/\/+$/, "");
export const OPENAI_API_KEY = process.env.OPENAI_API_KEY || "";
export const OPENAI_MODEL = process.env.OPENAI_MODEL || "";
// Kirim response_format json_object (set OPENAI_JSON_MODE=false bila router Anda menolaknya).
export const OPENAI_JSON_MODE = (process.env.OPENAI_JSON_MODE ?? "true") !== "false";

// DeepSeek (juga OpenAI-compatible). Cukup isi DEEPSEEK_API_KEY untuk mengaktifkan.
// Model valid: "deepseek-chat" (V3) atau "deepseek-reasoner" (R1).
export const DEEPSEEK_API_KEY = process.env.DEEPSEEK_API_KEY || "";
export const DEEPSEEK_MODEL = process.env.DEEPSEEK_MODEL || "deepseek-chat";
export const DEEPSEEK_BASE_URL = (process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com/v1")
  .trim()
  .replace(/\/+$/, "");
export const DEEPSEEK_JSON_MODE = (process.env.DEEPSEEK_JSON_MODE ?? "true") !== "false";

// Whisper model size: tiny | base | small | medium | large-v3
export const WHISPER_MODEL = process.env.WHISPER_MODEL || "base";

// Kode bahasa ISO (id, en, ...) atau "auto" untuk deteksi otomatis.
// Mengunci bahasa meningkatkan akurasi transkripsi secara signifikan.
export const WHISPER_LANGUAGE = process.env.WHISPER_LANGUAGE || "auto";

// Gaya caption yang dibakar ke video
export const CAPTION_FONT_SIZE = Number(process.env.CAPTION_FONT_SIZE || 92);
export const CAPTION_UPPERCASE = (process.env.CAPTION_UPPERCASE ?? "true") !== "false";
// Warna highlight kata aktif (hex RGB tanpa '#'), bergilir per baris
export const CAPTION_COLORS = (process.env.CAPTION_COLORS || "FFD400,3DFF7E,00E5FF,FF4D8D")
  .split(",")
  .map((c) => c.trim())
  .filter(Boolean);

// Batas jumlah klip yang diminta ke AI
export const MAX_CLIPS = Number(process.env.MAX_CLIPS || 6);
export const MIN_CLIP_SECONDS = Number(process.env.MIN_CLIP_SECONDS || 15);
export const MAX_CLIP_SECONDS = Number(process.env.MAX_CLIP_SECONDS || 75);

// Lokal target penilaian viral:
//   "id"     = Mode Indonesia (rubrik & gaya FYP Indonesia: relatable, hook 3 detik,
//              topik yang naik di ID, hashtag fyp, rambu SARA).
//   "global" = rubrik umum (hook/retensi/nilai konten).
// Default "id" karena app ini menyasar pasar Indonesia. Bisa dipaksa per video nanti
// lewat field project.viralLocale.
export const VIRAL_LOCALE = (process.env.VIRAL_LOCALE || "id").toLowerCase();

// ===== Tren nyata (Tuas B) =====
// Menyuntik daftar topik yang SEDANG NAIK di Indonesia ke prompt analisis, agar AI
// memberi bonus skor untuk klip yang nyambung dengan tren hari ini.
//   - Google Trends (RSS "trending now", geo=ID): TANPA API key.
//   - YouTube Trending (Data API v3, chart=mostPopular, regionCode=ID): BUTUH YOUTUBE_API_KEY.
// Bila keduanya gagal/ tak ada key, analisis tetap jalan (tanpa blok tren).
export const TRENDS_ENABLED = (process.env.TRENDS_ENABLED ?? "true") !== "false";
export const TRENDS_REGION = (process.env.TRENDS_REGION || "ID").trim().toUpperCase();
// Cache hasil tren (menit) agar tak memanggil sumber tiap analisis. Tren berubah lambat.
export const TRENDS_TTL_MINUTES = Math.max(5, Number(process.env.TRENDS_TTL_MINUTES || 120));
// Batas jumlah topik yang dimasukkan ke prompt.
export const TRENDS_MAX_ITEMS = Math.max(3, Number(process.env.TRENDS_MAX_ITEMS || 20));
// YouTube Data API v3 key (opsional). Tanpa ini, hanya Google Trends yang dipakai.
export const YOUTUBE_API_KEY = (process.env.YOUTUBE_API_KEY || "").trim();
// Sumber tren via AI: minta provider AI (DeepSeek/Claude/router lokal) memperluas tren
// Google Trends menjadi topik/hashtag yang sedang naik di TikTok/Reels/Shorts Indonesia.
// TANPA perlu API key sosial media. Set TRENDS_AI=false untuk mematikan.
export const TRENDS_AI = (process.env.TRENDS_AI ?? "true") !== "false";

// ===== Thumbnail klip berjudul =====
// Bakar judul/momen klip ke thumbnail agar lebih eye-catching (gaya thumbnail FYP).
export const THUMB_TITLE = (process.env.THUMB_TITLE ?? "true") !== "false";
// Warna teks judul thumbnail (hex RGB tanpa '#'). Default kuning terang (ikut warna caption pertama).
export const THUMB_ACCENT = (process.env.THUMB_ACCENT || CAPTION_COLORS[0] || "FFD400").replace(/^#/, "");

// ===== Judul dibakar ke VIDEO (hook) =====
// Tampilkan judul sebagai banner di beberapa detik awal video, supaya ikut terlihat
// saat video diputar/diunduh (bukan cuma di thumbnail). Set VIDEO_TITLE=false untuk mematikan.
export const VIDEO_TITLE = (process.env.VIDEO_TITLE ?? "true") !== "false";
// Berapa detik judul tampil di awal video.
export const VIDEO_TITLE_SECONDS = Math.max(1, Number(process.env.VIDEO_TITLE_SECONDS || 3.5));

// ===== Mode "Split → Portrait" =====
// Membagi video panjang menjadi N klip berurutan, lalu tiap klip dijadikan 9:16
// dengan video utama di tengah dan background blur (atau gambar) di atas-bawah.
// Jumlah klip default bila pengguna tidak mengisi.
export const REELS_DEFAULT_CLIPS = Number(process.env.REELS_DEFAULT_CLIPS || 18);
// Batas atas jumlah klip yang boleh diminta.
export const REELS_MAX_CLIPS = Number(process.env.REELS_MAX_CLIPS || 40);
// Tinggi (px) video utama di kanvas 1080x1920. Makin besar = video makin besar,
// sisi kiri-kanan makin terpotong, background atas-bawah makin tipis. Harus genap.
export const REELS_FG_HEIGHT = Number(process.env.REELS_FG_HEIGHT || 1080);
// Kekuatan blur background (boxblur luma_radius).
export const REELS_BLUR = Number(process.env.REELS_BLUR || 24);

// Overlay teks pada mode "Split → Portrait" (badge judul, badge "Part N", watermark).
export const REELS_BADGE_COLOR = process.env.REELS_BADGE_COLOR || "red"; // warna kotak badge judul & Part N
export const REELS_TITLE_FONTSIZE = Number(process.env.REELS_TITLE_FONTSIZE || 68);
export const REELS_PART_FONTSIZE = Number(process.env.REELS_PART_FONTSIZE || 58);
export const REELS_WATERMARK_FONTSIZE = Number(process.env.REELS_WATERMARK_FONTSIZE || 40);
export const REELS_WATERMARK_LOGO_WIDTH = Number(process.env.REELS_WATERMARK_LOGO_WIDTH || 220);

// ===== Auto-pantau akun (X / TikTok) =====
// Penjadwal yang memeriksa akun terdaftar secara berkala lalu mengunduh klip baru
// dan menjalankannya lewat pipeline "Get clips in 1 click".
// MONITOR_AUTOSTART = jalankan penjadwal otomatis saat server menyala.
export const MONITOR_AUTOSTART = (process.env.MONITOR_AUTOSTART ?? "true") !== "false";
// Selang waktu antar pemeriksaan otomatis (menit).
export const MONITOR_INTERVAL_MINUTES = Math.max(
  1,
  Number(process.env.MONITOR_INTERVAL_MINUTES || 10)
);
// Berapa klip terbaru yang diambil per akun pada tiap pemeriksaan (batas default form).
export const MONITOR_MAX_PER_CHECK = Math.max(1, Number(process.env.MONITOR_MAX_PER_CHECK || 3));

// ===== Cookies yt-dlp =====
// Mengunduh video X (Twitter) hampir selalu butuh login. Isi salah satu:
//   - X_COOKIES_FILE: path file cookies format Netscape (mis. hasil ekspor ekstensi browser).
//   - YTDLP_COOKIES_FROM_BROWSER: nama browser (chrome|edge|firefox|brave) agar yt-dlp
//     membaca cookies langsung dari browser tempat Anda login ke X/TikTok.
// TikTok umumnya bisa tanpa cookies untuk video publik (dan diunduh TANPA watermark).
export const X_COOKIES_FILE = (process.env.X_COOKIES_FILE || "").trim();
export const TIKTOK_COOKIES_FILE = (process.env.TIKTOK_COOKIES_FILE || "").trim();
export const YTDLP_COOKIES_FROM_BROWSER = (process.env.YTDLP_COOKIES_FROM_BROWSER || "").trim();

// ===== Auto-rekam pertandingan (instant replay) =====
// Bot merekam layar/jendela secara terus-menerus ke buffer bergulir, mengawasi
// momen heboh (suara/papan skor/API), lalu memotong jendela klip otomatis.
//
// -- Perekaman layar (ffmpeg gdigrab) --
export const CAP_FPS = Number(process.env.CAP_FPS || 20);
export const CAP_PRESET = process.env.CAP_PRESET || "veryfast"; // preset NVENC (p1..p7) atau nama x264 (ultrafast..slow, dipetakan otomatis)
export const CAP_CRF = Number(process.env.CAP_CRF || 23);
export const CAP_SEGMENT_SECONDS = Math.max(1, Number(process.env.CAP_SEGMENT_SECONDS || 2));
// Berapa detik riwayat (buffer bergulir) yang disimpan sebelum dibuang janitor.
export const CAP_BUFFER_SECONDS = Math.max(30, Number(process.env.CAP_BUFFER_SECONDS || 150));
// Perangkat audio dshow untuk LOOPBACK suara sistem (mis. "Stereo Mix (Realtek(R) Audio)"
// atau "CABLE Output (VB-Audio Virtual Cable)"). Kosong = rekam tanpa audio
// (deteksi suara nonaktif; andalkan OCR/API).
export const CAP_AUDIO_DEVICE = (process.env.CAP_AUDIO_DEVICE || "").trim();

// -- Jendela klip di sekitar momen terdeteksi --
export const CLIP_PRE_SECONDS = Math.max(3, Number(process.env.CLIP_PRE_SECONDS || 25));
export const CLIP_POST_SECONDS = Math.max(2, Number(process.env.CLIP_POST_SECONDS || 20));
// Jeda minimum antar pemicu agar satu gol tak jadi banyak klip (detik).
export const TRIGGER_COOLDOWN_SECONDS = Math.max(5, Number(process.env.TRIGGER_COOLDOWN_SECONDS || 25));

// -- Detektor suara (lonjakan loudness ebur128) --
// Picu bila loudness sesaat (M, LUFS) melampaui baseline + ambang ini selama sustain.
export const AUDIO_THRESHOLD_DB = Number(process.env.AUDIO_THRESHOLD_DB || 8);
export const AUDIO_SUSTAIN_MS = Number(process.env.AUDIO_SUSTAIN_MS || 700);
export const AUDIO_BASELINE_SECONDS = Number(process.env.AUDIO_BASELINE_SECONDS || 20);

// -- Detektor API skor langsung (default: API-Football / api-sports.io v3) --
export const SCORE_API_URL = (process.env.SCORE_API_URL || "https://v3.football.api-sports.io")
  .trim()
  .replace(/\/+$/, "");
export const SCORE_API_KEY = (process.env.SCORE_API_KEY || "").trim();
export const SCORE_API_KEY_HEADER = (process.env.SCORE_API_KEY_HEADER || "x-apisports-key").trim();
export const SCORE_API_POLL_SECONDS = Math.max(10, Number(process.env.SCORE_API_POLL_SECONDS || 20));

// -- Detektor OCR papan skor (butuh tesseract terpasang di PATH) --
export const OCR_POLL_SECONDS = Math.max(2, Number(process.env.OCR_POLL_SECONDS || 4));
export const TESSERACT_PATH = (process.env.TESSERACT_PATH || "tesseract").trim();

// ===== Klip Highlight Fokus (auto-follow bola & pemain) =====
// Menganalisis di mana gerakan terkonsentrasi tiap saat (di sekitar gol = bola +
// pemain yang mencetak + kiper), lalu memotong/menggeser bingkai 9:16 mengikutinya.
// -- Pass analisis gerakan (frame mini grayscale) --
export const FOCUS_ANALYZE_FPS = Math.max(2, Number(process.env.FOCUS_ANALYZE_FPS || 6));
export const FOCUS_ANALYZE_WIDTH = Math.max(16, Number(process.env.FOCUS_ANALYZE_WIDTH || 64));
export const FOCUS_ANALYZE_HEIGHT = Math.max(9, Number(process.env.FOCUS_ANALYZE_HEIGHT || 36));
// Penghalusan jalur kamera (detik). Memakai rata-rata TERPUSAT (centered) sehingga
// mulus TANPA lag/telat. Jangan terlalu besar agar kamera tetap responsif ke bola.
export const FOCUS_SMOOTH_SECONDS = Math.max(0.2, Number(process.env.FOCUS_SMOOTH_SECONDS || 1.4));
// Pengaman kecepatan geser kamera (fraksi lebar layar per detik). Dibuat longgar agar
// kamera bisa mengejar sprint bola; hanya mencegah lonjakan ekstrem akibat noise.
export const FOCUS_MAX_PAN_PER_SECOND = Math.max(0.05, Number(process.env.FOCUS_MAX_PAN_PER_SECOND || 0.8));
// Bila input lebih panjang dari ini, ambil hanya jendela di sekitar momen puncak (detik).
export const FOCUS_MAX_SECONDS = Math.max(8, Number(process.env.FOCUS_MAX_SECONDS || 60));
// Berapa detik sebelum momen puncak untuk mulai jendela klip (bila input dipotong).
export const FOCUS_PRE_SECONDS = Math.max(2, Number(process.env.FOCUS_PRE_SECONDS || 18));
// Input lebih pendek dari ini diproses utuh sebagai 1 klip; lebih panjang → deteksi
// beberapa momen (gol) dan buat 1 klip per momen.
export const FOCUS_SINGLE_MAX_SECONDS = Math.max(20, Number(process.env.FOCUS_SINGLE_MAX_SECONDS || 70));
// Jumlah maksimum momen (gol) yang dideteksi dari satu video panjang (sebelum digabung).
export const FOCUS_MAX_CLIPS = Math.max(1, Number(process.env.FOCUS_MAX_CLIPS || 8));
// Jendela tiap klip momen: sebelum & sesudah puncak (detik). Post dibuat panjang agar
// proses gol + selebrasi tertangkap sampai kickoff berjalan lagi (total ~1,5 menit).
export const FOCUS_CLIP_PRE_SECONDS = Math.max(2, Number(process.env.FOCUS_CLIP_PRE_SECONDS || 20));
export const FOCUS_CLIP_POST_SECONDS = Math.max(2, Number(process.env.FOCUS_CLIP_POST_SECONDS || 80));
// Jarak minimum antar PUNCAK terdeteksi (detik) — sekadar agar satu momen tak terhitung
// ganda. Tak lagi terikat panjang klip: jendela yang tumpang tindih akan DIGABUNG.
export const FOCUS_MIN_GAP_SECONDS = Math.max(10, Number(process.env.FOCUS_MIN_GAP_SECONDS || 30));
// Batas atas panjang satu klip hasil penggabungan (detik) agar tak membengkak.
export const FOCUS_MAX_CLIP_SECONDS = Math.max(30, Number(process.env.FOCUS_MAX_CLIP_SECONDS || 180));
// Tingkat zoom default (1 = ikuti permainan; >1 = lebih dekat ke pemain). Batas 1..2.
export const FOCUS_DEFAULT_ZOOM = Math.min(2, Math.max(1, Number(process.env.FOCUS_DEFAULT_ZOOM || 1.15)));

// ===== Kamera presisi via Gemini Vision =====
// Gemini "melihat" frame-frame klip lalu mengembalikan posisi bola/aksi tiap waktu,
// dipakai sebagai jalur kamera (lebih presisi daripada heuristik gerakan).
export const GEMINI_API_KEY = (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || "").trim();
export const GEMINI_MODEL = (process.env.GEMINI_MODEL || "gemini-2.5-flash").trim();
export const GEMINI_BASE_URL = (process.env.GEMINI_BASE_URL || "https://generativelanguage.googleapis.com/v1beta")
  .trim()
  .replace(/\/+$/, "");
// Berapa frame per detik yang diambil & dikirim ke Gemini untuk melacak bola.
export const FOCUS_VISION_FPS = Math.max(0.25, Number(process.env.FOCUS_VISION_FPS || 1));
// Batas jumlah frame per klip (mengontrol biaya & ukuran request).
export const FOCUS_VISION_MAX_FRAMES = Math.max(10, Number(process.env.FOCUS_VISION_MAX_FRAMES || 90));
// Lebar frame (px) yang dikirim ke Gemini (kecil = murah & cepat).
export const FOCUS_VISION_FRAME_WIDTH = Math.max(256, Number(process.env.FOCUS_VISION_FRAME_WIDTH || 512));
