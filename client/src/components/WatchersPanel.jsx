import { useEffect, useRef, useState } from "react";
import { api } from "../api.js";

function platformOf(url) {
  const u = String(url).toLowerCase();
  if (/x\.com|twitter\.com/.test(u)) return "x";
  if (/tiktok\.com/.test(u)) return "tiktok";
  return null;
}

function timeAgo(iso) {
  if (!iso) return "belum pernah";
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.round(diff / 60000);
  if (m < 1) return "barusan";
  if (m < 60) return `${m} menit lalu`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} jam lalu`;
  return `${Math.round(h / 24)} hari lalu`;
}

export default function WatchersPanel() {
  const [watchers, setWatchers] = useState([]);
  const [config, setConfig] = useState(null);
  const [url, setUrl] = useState("");
  const [label, setLabel] = useState("");
  const [maxPerCheck, setMaxPerCheck] = useState(3);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [open, setOpen] = useState(false);
  const pollRef = useRef(null);

  const platform = platformOf(url);

  async function refresh() {
    try {
      const list = await api.listWatchers();
      setWatchers(list);
    } catch {
      // diamkan; akan dicoba lagi pada poll berikutnya
    }
  }

  useEffect(() => {
    api.monitorConfig().then(setConfig).catch(() => {});
    refresh();
    pollRef.current = setInterval(refresh, 5000);
    return () => clearInterval(pollRef.current);
  }, []);

  async function add() {
    const clean = url.trim();
    if (!clean || busy) return;
    if (!platformOf(clean)) {
      setError("URL harus profil X (x.com/…) atau TikTok (tiktok.com/@…).");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.addWatcher({ url: clean, label: label.trim(), maxPerCheck: Number(maxPerCheck) });
      setUrl("");
      setLabel("");
      await refresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function toggle(w) {
    await api.updateWatcher(w.id, { enabled: !w.enabled }).catch(() => {});
    refresh();
  }

  function checkNow(w) {
    setWatchers((prev) => prev.map((x) => (x.id === w.id ? { ...x, status: "checking" } : x)));
    api.checkWatcher(w.id).catch(() => {}).finally(refresh);
  }

  async function remove(w) {
    if (!confirm(`Hentikan pantau "${w.label}"?`)) return;
    await api.deleteWatcher(w.id).catch(() => {});
    refresh();
  }

  async function checkAll() {
    setWatchers((prev) => prev.map((x) => (x.enabled ? { ...x, status: "checking" } : x)));
    api.checkAllWatchers().then((r) => r?.watchers && setWatchers(r.watchers)).catch(() => {});
  }

  const xCookieMissing = config && !config.xCookies;

  return (
    <div className="watch-card">
      <button className="watch-head" onClick={() => setOpen((v) => !v)}>
        <span className="watch-title">
          📡 Auto-pantau akun X / TikTok
          {watchers.length > 0 && <span className="watch-count">{watchers.length}</span>}
        </span>
        <span className="watch-sub">
          {config
            ? `Cek otomatis tiap ${config.intervalMinutes} menit → klip baru langsung jadi 9:16`
            : "Pantau akun & unduh highlight baru otomatis"}
          <span className="watch-chevron">{open ? "▲" : "▼"}</span>
        </span>
      </button>

      {open && (
        <div className="watch-body">
          <div className="watch-add">
            <div className="link-input-wrap">
              <span className="link-icon">{platform === "x" ? "𝕏" : platform === "tiktok" ? "🎵" : "🔗"}</span>
              <input
                className="link-input"
                placeholder="Tempel link profil, mis. https://www.tiktok.com/@fifaworldcup"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && add()}
                disabled={busy}
              />
            </div>
            <div className="watch-add-row">
              <input
                className="watch-text"
                placeholder="Nama (opsional)"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                disabled={busy}
              />
              <label className="watch-num-label">
                Ambil
                <input
                  className="watch-num"
                  type="number"
                  min="1"
                  max="20"
                  value={maxPerCheck}
                  onChange={(e) => setMaxPerCheck(e.target.value)}
                  disabled={busy}
                />
                klip terbaru
              </label>
              <button className="btn btn-primary btn-sm" onClick={add} disabled={busy || !url.trim()}>
                {busy ? "..." : "➕ Pantau"}
              </button>
            </div>
          </div>

          {error && <div className="error-text">{error}</div>}

          {platform === "x" && xCookieMissing && (
            <div className="watch-warn">
              ⚠️ Unduh video X biasanya butuh login. Set <code>X_COOKIES_FILE</code> atau{" "}
              <code>YTDLP_COOKIES_FROM_BROWSER</code> di <code>server/.env</code> (lihat{" "}
              <code>.env.example</code>), lalu restart server.
            </div>
          )}

          {watchers.length === 0 ? (
            <p className="muted watch-empty">
              Belum ada akun dipantau. Tambahkan profil X/TikTok di atas — app akan cek berkala dan
              otomatis mengunduh klip baru lalu memprosesnya menjadi klip 9:16.
            </p>
          ) : (
            <>
              <div className="watch-list">
                {watchers.map((w) => (
                  <div key={w.id} className={`watch-item ${w.enabled ? "" : "is-off"}`}>
                    <div className="watch-item-main">
                      <span className={`watch-plat watch-plat-${w.platform}`}>
                        {w.platform === "x" ? "𝕏" : "🎵"}
                      </span>
                      <div className="watch-item-info">
                        <a className="watch-item-label" href={w.url} target="_blank" rel="noreferrer">
                          {w.label}
                        </a>
                        <div className="watch-item-meta">
                          {w.status === "checking" ? (
                            <span className="watch-status checking">⏳ Memeriksa…</span>
                          ) : w.status === "error" ? (
                            <span className="watch-status error" title={w.lastError || ""}>
                              ⚠️ Error
                            </span>
                          ) : (
                            <span className="watch-status">✓ {timeAgo(w.lastCheckedAt)}</span>
                          )}
                          <span className="muted">· {w.totalDownloaded || 0} terunduh · ambil {w.maxPerCheck}</span>
                        </div>
                        {w.status === "error" && w.lastError && (
                          <div className="watch-err">{w.lastError}</div>
                        )}
                      </div>
                    </div>
                    <div className="watch-item-actions">
                      <button
                        className="watch-icon-btn"
                        title="Periksa sekarang"
                        onClick={() => checkNow(w)}
                        disabled={w.status === "checking"}
                      >
                        🔄
                      </button>
                      <button
                        className="watch-icon-btn"
                        title={w.enabled ? "Jeda" : "Aktifkan"}
                        onClick={() => toggle(w)}
                      >
                        {w.enabled ? "⏸️" : "▶️"}
                      </button>
                      <button className="watch-icon-btn" title="Hapus" onClick={() => remove(w)}>
                        🗑️
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              <button className="btn btn-ghost btn-sm watch-checkall" onClick={checkAll}>
                🔄 Periksa semua sekarang
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
