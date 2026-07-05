import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api.js";

// Preset zoom: makin tinggi makin dekat ke pemain.
const ZOOM_PRESETS = [
  { key: "wide", label: "📺 Lebar (ikuti permainan)", value: 1.0 },
  { key: "medium", label: "🎯 Sedang", value: 1.15 },
  { key: "close", label: "🔍 Dekat (sorot pemain)", value: 1.35 },
];

export default function FocusClipPanel() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const [video, setVideo] = useState(null);
  const [url, setUrl] = useState("");
  const [zoom, setZoom] = useState("medium");
  const [follow, setFollow] = useState(true);
  const [aiAnalyze, setAiAnalyze] = useState(true);
  const [visionCamera, setVisionCamera] = useState(false);
  const [customPrompt, setCustomPrompt] = useState("");

  const fileInput = useRef(null);
  const navigate = useNavigate();

  async function start() {
    if (busy) return;
    if (!video && !url.trim()) {
      setError("Pilih file highlight atau tempel link YouTube/Twitch untuk diunduh otomatis.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const zoomValue = ZOOM_PRESETS.find((z) => z.key === zoom)?.value ?? 1.15;
      const project = await api.createFocus({
        video: video || null,
        url: video ? null : url.trim(), // file diutamakan; jika tidak ada, pakai link
        zoom: zoomValue,
        follow,
        aiAnalyze,
        visionCamera,
        customPrompt: customPrompt.trim(),
      });
      navigate(`/project/${project.id}`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <div className="watch-card">
      <button className="watch-head" onClick={() => setOpen((v) => !v)}>
        <span className="watch-title">⚽ Klip Highlight Fokus (bola &amp; pemain)</span>
        <span className="watch-sub">
          Bingkai 9:16 otomatis mengikuti aksi — bola &amp; pemain yang mencetak gol
          <span className="watch-chevron">{open ? "▲" : "▼"}</span>
        </span>
      </button>

      {open && (
        <div className="watch-body">
          <div className="match-form">
            <p className="split-intro">
              Ambil sebuah highlight (gol / momen penting), lalu app menganalisis ke mana
              gerakan terkuat berpindah tiap saat — di sekitar gol itu bola + pemain yang
              menjebol gawang — dan menggeser/memperbesar bingkai 9:16 mengikutinya. Tanpa
              caption, tanpa AI teks. Cocok untuk Shorts/Reels/TikTok.
            </p>

            {/* ===== Sumber: upload ATAU link (otomatis diunduh) ===== */}
            <div className="match-label">Sumber video</div>

            <input
              className="watch-text"
              placeholder="🔗 Tempel link YouTube/Twitch (otomatis diunduh via yt-dlp)"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              disabled={busy || !!video}
              onKeyDown={(e) => e.key === "Enter" && start()}
            />

            <div className="match-or">— atau —</div>

            <div className="link-actions">
              <button
                className="btn btn-ghost split-file-btn"
                onClick={() => fileInput.current?.click()}
                disabled={busy || !!url.trim()}
              >
                {video ? `🎬 ${video.name}` : "⬆️ Upload file highlight"}
              </button>
              {video && (
                <button
                  className="btn btn-ghost btn-sm"
                  onClick={() => setVideo(null)}
                  disabled={busy}
                  title="Hapus file"
                >
                  ✕
                </button>
              )}
              <input
                ref={fileInput}
                type="file"
                accept="video/*"
                hidden
                onChange={(e) => setVideo(e.target.files?.[0] || null)}
              />
            </div>

            {/* ===== Zoom ===== */}
            <div className="match-divider">Seberapa dekat bingkai</div>
            <div className="match-row">
              <div className="live-presets">
                {ZOOM_PRESETS.map((z) => (
                  <button
                    key={z.key}
                    className={`chip ${zoom === z.key ? "active" : ""}`}
                    onClick={() => setZoom(z.key)}
                    disabled={busy}
                  >
                    {z.label}
                  </button>
                ))}
              </div>
            </div>

            <label className="split-check">
              <input
                type="checkbox"
                checked={follow}
                onChange={(e) => setFollow(e.target.checked)}
                disabled={busy}
              />
              <span>Ikuti aksi (geser kamera mengejar bola). Matikan untuk crop tengah statis.</span>
            </label>

            <label className="split-check">
              <input
                type="checkbox"
                checked={aiAnalyze}
                onChange={(e) => setAiAnalyze(e.target.checked)}
                disabled={busy}
              />
              <span>
                🧠 Analisa AI — <b>Gemini menonton video</b> untuk menemukan <b>semua gol</b> + detiknya,
                lalu <b>DeepSeek</b> melengkapi tim, pemain &amp; caption dari komentar (Whisper). Momen
                jadi tepat &amp; caption akurat. Lebih lama; bila tak tersedia → fallback ke deteksi gerakan.
              </span>
            </label>

            <label className="split-check">
              <input
                type="checkbox"
                checked={visionCamera}
                onChange={(e) => setVisionCamera(e.target.checked)}
                disabled={busy}
              />
              <span>
                🎯 Kamera presisi (Gemini Vision) — Gemini "melihat" frame klip &amp; melacak posisi
                <b> bola</b> agar kamera mengarah presisi (bukan tebakan gerakan). Butuh
                <code> GEMINI_API_KEY</code> di <code>server/.env</code>; ada biaya API &amp; lebih lama.
                Bila tak ada, otomatis pakai deteksi gerakan.
              </span>
            </label>

            <div className="match-divider">📝 Prompt &amp; momen manual (opsional)</div>
            <textarea
              className="focus-prompt"
              placeholder={
                "Tulis instruksimu agar AI lebih akurat, dan/atau tempel DETIK hasil analisamu sendiri.\n" +
                "Contoh:\n" +
                "Fokus hanya gol Spanyol, abaikan peluang.\n" +
                "Gol 1: 2:41 (Verena Torres, umpan silang)\n" +
                "Gol 2: 5:30\n" +
                "Gol 3: 7:12\n" +
                "Gol 4: 9:30"
              }
              value={customPrompt}
              onChange={(e) => setCustomPrompt(e.target.value)}
              disabled={busy}
            />
            <div className="match-hint">
              Jika kamu menulis <b>waktu</b> (mis. <code>2:41</code>, <code>1:05:30</code>, atau
              <code> 161 detik</code>), app membuat klip <b>tepat di detik itu</b> — paling akurat
              karena ikut analisamu. Teks instruksinya juga dikirim ke Gemini/DeepSeek untuk
              menguatkan akurasi &amp; caption.
            </div>

            <div className="match-hint">
              Input panjang dipotong otomatis di beberapa momen paling heboh (kandidat gol),
              tiap klip ~1,5 menit agar gol + selebrasi tertangkap sampai kickoff. Momen yang
              berdekatan digabung jadi satu klip panjang. Sumber landscape (16:9) terbaik.
            </div>

            {error && <div className="error-text">{error}</div>}

            <button className="btn btn-primary btn-big" onClick={start} disabled={busy}>
              {busy ? "Memproses..." : "✨ Buat klip fokus"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
