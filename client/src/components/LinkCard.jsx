import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api.js";
import { useCredits } from "../hooks/useCredits.js";

const LIVE_PRESETS = [5, 10, 15, 30];

export default function LinkCard() {
  const [mode, setMode] = useState("video"); // "video" | "live" | "split"
  const [url, setUrl] = useState("");
  const [customPrompt, setCustomPrompt] = useState("");
  const [idMode, setIdMode] = useState(true); // Mode Indonesia: nilai momen untuk FYP/trending ID
  const [minutes, setMinutes] = useState(10);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const fileInput = useRef(null);
  const navigate = useNavigate();
  const { spendCredits } = useCredits();

  // State khusus mode "split"
  const [splitVideo, setSplitVideo] = useState(null);
  const [clipCount, setClipCount] = useState(18);
  const [useCaptions, setUseCaptions] = useState(false);
  const [bgType, setBgType] = useState("blur"); // "blur" | "image"
  const [bgImage, setBgImage] = useState(null);
  const [badgeTitle, setBadgeTitle] = useState("");
  const [watermarkText, setWatermarkText] = useState("");
  const [logo, setLogo] = useState(null);
  const [partBadge, setPartBadge] = useState(true);
  const [partStart, setPartStart] = useState(1);
  const splitVideoInput = useRef(null);
  const bgImageInput = useRef(null);
  const logoInput = useRef(null);

  async function submitUrl() {
    if (!url.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const project = await api.createFromUrl(url.trim(), customPrompt.trim(), idMode ? "id" : "global");
      spendCredits(10);
      navigate(`/project/${project.id}`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  async function submitLive() {
    if (!url.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const project = await api.createFromLive(url.trim(), minutes);
      spendCredits(10);
      navigate(`/project/${project.id}`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  async function submitFile(event) {
    const file = event.target.files?.[0];
    if (!file || busy) return;
    setBusy(true);
    setError(null);
    try {
      const project = await api.uploadFile(file, customPrompt.trim(), idMode ? "id" : "global");
      spendCredits(10);
      navigate(`/project/${project.id}`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  async function submitSplit() {
    if (!splitVideo || busy) return;
    if (bgType === "image" && !bgImage) {
      setError("Pilih gambar background, atau ganti ke mode Blur.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const project = await api.createSplit({
        video: splitVideo,
        clipCount: Number(clipCount),
        captions: useCaptions,
        background: bgType === "image" ? bgImage : null,
        badgeTitle: badgeTitle.trim(),
        watermarkText: logo ? "" : watermarkText.trim(),
        logo,
        partBadge,
        partStart: Number(partStart) || 1,
      });
      spendCredits(10);
      navigate(`/project/${project.id}`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  const submit = mode === "live" ? submitLive : mode === "split" ? submitSplit : submitUrl;
  const splitReady = !!splitVideo && Number(clipCount) >= 2;

  return (
    <div className="link-card">
      <div className="link-tabs">
        <button
          className={`link-tab ${mode === "video" ? "active" : ""}`}
          onClick={() => { setMode("video"); setError(null); }}
          disabled={busy}
        >
          🎬 Video / VOD
        </button>
        <button
          className={`link-tab ${mode === "live" ? "active" : ""}`}
          onClick={() => { setMode("live"); setError(null); }}
          disabled={busy}
        >
          🔴 Live stream
        </button>
        <button
          className={`link-tab ${mode === "split" ? "active" : ""}`}
          onClick={() => { setMode("split"); setError(null); }}
          disabled={busy}
        >
          ✂️ Split → Portrait
        </button>
      </div>

      {mode !== "split" && (
        <div className="link-input-wrap">
          <span className="link-icon">{mode === "live" ? "🔴" : "🔗"}</span>
          <input
            className="link-input"
            placeholder={
              mode === "live"
                ? "Tempel link livestream yang sedang berlangsung"
                : "Tempel link YouTube atau Twitch"
            }
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && submit()}
            disabled={busy}
          />
        </div>
      )}

      {mode === "live" && (
        <div className="live-controls">
          <span className="live-controls-label">Rekam selama</span>
          <div className="live-presets">
            {LIVE_PRESETS.map((m) => (
              <button
                key={m}
                className={`chip ${minutes === m ? "active" : ""}`}
                onClick={() => setMinutes(m)}
                disabled={busy}
              >
                {m} mnt
              </button>
            ))}
          </div>
          <p className="live-hint">
            Perekaman berjalan real-time: merekam {minutes} menit memakan waktu sekitar {minutes} menit
            sebelum klip dibuat.
          </p>
        </div>
      )}

      {mode === "video" && (
        <>
          <textarea
            className="focus-prompt"
            placeholder={
              "📝 Prompt AI (opsional) — arahkan AI memilih momen sesuai maumu.\n" +
              "Contoh: Fokus ke momen lucu & punchline saja, hindari bagian intro. Buat caption gaya santai."
            }
            value={customPrompt}
            onChange={(e) => setCustomPrompt(e.target.value)}
            disabled={busy}
          />
          <label className="split-check">
            <input
              type="checkbox"
              checked={idMode}
              onChange={(e) => setIdMode(e.target.checked)}
              disabled={busy}
            />
            <span>
              🇮🇩 <b>Mode Indonesia</b> — nilai momen untuk FYP/trending Indonesia
              (hook 3 detik, relatable, hashtag lokal). Matikan untuk rubrik global.
            </span>
          </label>
          <div className="link-actions">
            <button className="btn btn-ghost" onClick={() => fileInput.current?.click()} disabled={busy}>
              ⬆️ Upload
            </button>
            <input
              ref={fileInput}
              type="file"
              accept="video/*"
              hidden
              onChange={submitFile}
            />
          </div>
        </>
      )}

      {mode === "split" && (
        <div className="split-panel">
          <p className="split-intro">
            Video landscape panjang dibagi menjadi beberapa klip 9:16 berurutan — video di tengah,
            atas-bawah diberi background blur atau gambar. Tanpa deteksi wajah, tanpa AI memilih momen.
          </p>

          <div className="link-actions">
            <button
              className="btn btn-ghost split-file-btn"
              onClick={() => splitVideoInput.current?.click()}
              disabled={busy}
            >
              {splitVideo ? `🎬 ${splitVideo.name}` : "⬆️ Pilih video landscape"}
            </button>
            <input
              ref={splitVideoInput}
              type="file"
              accept="video/*"
              hidden
              onChange={(e) => setSplitVideo(e.target.files?.[0] || null)}
            />
          </div>

          <label className="split-row">
            <span className="split-label">Jumlah klip</span>
            <input
              className="split-number"
              type="number"
              min="2"
              max="40"
              value={clipCount}
              onChange={(e) => setClipCount(e.target.value)}
              disabled={busy}
            />
          </label>

          <div className="split-row">
            <span className="split-label">Background atas-bawah</span>
            <div className="live-presets">
              <button
                className={`chip ${bgType === "blur" ? "active" : ""}`}
                onClick={() => setBgType("blur")}
                disabled={busy}
              >
                Blur video
              </button>
              <button
                className={`chip ${bgType === "image" ? "active" : ""}`}
                onClick={() => setBgType("image")}
                disabled={busy}
              >
                🖼️ Gambar
              </button>
            </div>
          </div>

          {bgType === "image" && (
            <div className="link-actions">
              <button
                className="btn btn-ghost btn-sm split-file-btn"
                onClick={() => bgImageInput.current?.click()}
                disabled={busy}
              >
                {bgImage ? `🖼️ ${bgImage.name}` : "Pilih gambar background"}
              </button>
              <input
                ref={bgImageInput}
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => setBgImage(e.target.files?.[0] || null)}
              />
            </div>
          )}

          <label className="split-check">
            <input
              type="checkbox"
              checked={useCaptions}
              onChange={(e) => setUseCaptions(e.target.checked)}
              disabled={busy}
            />
            <span>Bakar caption karaoke (transkripsi otomatis — jauh lebih lama untuk video panjang)</span>
          </label>

          <div className="split-divider">Overlay teks (opsional)</div>

          <label className="split-row">
            <span className="split-label">Judul (badge atas)</span>
            <input
              className="split-text"
              type="text"
              placeholder="mis. Cars 2"
              value={badgeTitle}
              onChange={(e) => setBadgeTitle(e.target.value)}
              disabled={busy}
            />
          </label>

          <label className="split-check">
            <input
              type="checkbox"
              checked={partBadge}
              onChange={(e) => setPartBadge(e.target.checked)}
              disabled={busy}
            />
            <span>Badge "Part N" otomatis di tiap klip</span>
          </label>

          {partBadge && (
            <label className="split-row">
              <span className="split-label">Mulai dari Part</span>
              <input
                className="split-number"
                type="number"
                min="1"
                value={partStart}
                onChange={(e) => setPartStart(e.target.value)}
                disabled={busy}
              />
            </label>
          )}

          <label className="split-row">
            <span className="split-label">Watermark (teks)</span>
            <input
              className="split-text"
              type="text"
              placeholder="mis. Clipnema"
              value={watermarkText}
              onChange={(e) => setWatermarkText(e.target.value)}
              disabled={busy || !!logo}
            />
          </label>

          <div className="link-actions">
            <button
              className="btn btn-ghost btn-sm split-file-btn"
              onClick={() => logoInput.current?.click()}
              disabled={busy}
            >
              {logo ? `🖼️ ${logo.name}` : "…atau upload logo watermark (PNG)"}
            </button>
            {logo && (
              <button className="btn btn-ghost btn-sm" onClick={() => setLogo(null)} disabled={busy}>
                ✕
              </button>
            )}
            <input
              ref={logoInput}
              type="file"
              accept="image/png,image/*"
              hidden
              onChange={(e) => setLogo(e.target.files?.[0] || null)}
            />
          </div>
        </div>
      )}

      <button
        className="btn btn-primary btn-big"
        onClick={submit}
        disabled={
          busy ||
          (mode === "split" ? !splitReady : !url.trim())
        }
      >
        {busy
          ? "Memproses..."
          : mode === "live"
            ? `Rekam ${minutes} menit & buat klip`
            : mode === "split"
              ? `Bagi jadi ${clipCount || "?"} klip portrait`
              : "Get clips in 1 click"}
      </button>

      {error && <div className="error-text">{error}</div>}
    </div>
  );
}
