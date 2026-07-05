import { useEffect, useRef, useState } from "react";
import { api } from "../api.js";

function timeAgo(iso) {
  if (!iso) return "";
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return "barusan";
  if (m < 60) return `${m} mnt lalu`;
  return `${Math.round(m / 60)} jam lalu`;
}

const REASON_LABEL = {
  audio: "🔊 Suara",
  ocr: "🔢 Papan skor",
  api: "📡 API",
  manual: "🖐️ Manual",
};

export default function MatchCapturePanel() {
  const [caps, setCaps] = useState(null);
  const [sessions, setSessions] = useState([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const pollRef = useRef(null);

  // Form
  const [title, setTitle] = useState("");
  const [captureMode, setCaptureMode] = useState("desktop");
  const [windowTitle, setWindowTitle] = useState("");
  const [audioDevice, setAudioDevice] = useState("");
  const [useAudio, setUseAudio] = useState(false);
  const [useApi, setUseApi] = useState(true);
  const [apiFixtureId, setApiFixtureId] = useState("");
  const [useOcr, setUseOcr] = useState(false);
  const [region, setRegion] = useState({ x: 0, y: 0, w: 200, h: 80 });
  const [output, setOutput] = useState("raw");

  async function refresh() {
    try {
      setSessions(await api.listSessions());
    } catch {
      /* diam */
    }
  }

  useEffect(() => {
    api.sessionCapabilities().then(setCaps).catch(() => {});
    refresh();
    pollRef.current = setInterval(refresh, 4000);
    return () => clearInterval(pollRef.current);
  }, []);

  const hasAudioDevices = caps?.audioDevices?.length > 0;

  async function start() {
    if (busy) return;
    if (!useAudio && !useApi && !useOcr) {
      setError("Pilih minimal satu metode deteksi (suara / API / OCR).");
      return;
    }
    if (captureMode === "window" && !windowTitle.trim()) {
      setError("Isi judul jendela aplikasi pemutar (mode jendela).");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.createSession({
        title: title.trim(),
        captureMode,
        windowTitle: windowTitle.trim(),
        audioDevice: useAudio ? audioDevice : "",
        detectors: { audio: useAudio, api: useApi, ocr: useOcr },
        apiFixtureId: apiFixtureId.trim(),
        ocrRegion: useOcr ? region : null,
        output,
        start: true,
      });
      setTitle("");
      await refresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function stop(s) {
    await api.stopSession(s.id).catch(() => {});
    refresh();
  }
  async function startAgain(s) {
    await api.startSession(s.id).catch((e) => setError(e.message));
    refresh();
  }
  async function test(s) {
    await api.testTrigger(s.id).catch((e) => setError(e.message));
    refresh();
  }
  async function remove(s) {
    if (!confirm(`Hapus sesi "${s.title}" beserta semua klipnya?`)) return;
    await api.deleteSession(s.id).catch(() => {});
    refresh();
  }

  return (
    <div className="watch-card">
      <button className="watch-head" onClick={() => setOpen((v) => !v)}>
        <span className="watch-title">
          ⚽ Auto-rekam pertandingan (instant replay)
          {sessions.some((s) => s.isRunning) && <span className="match-live">● LIVE</span>}
        </span>
        <span className="watch-sub">
          Rekam layar terus-menerus, potong otomatis saat gol / momen heboh
          <span className="watch-chevron">{open ? "▲" : "▼"}</span>
        </span>
      </button>

      {open && (
        <div className="watch-body">
          {/* ===== Form sesi baru ===== */}
          <div className="match-form">
            <input
              className="watch-text"
              placeholder="Nama pertandingan, mis. Argentina vs Prancis"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              disabled={busy}
            />

            <div className="match-row">
              <span className="match-label">Sumber gambar</span>
              <div className="live-presets">
                <button
                  className={`chip ${captureMode === "desktop" ? "active" : ""}`}
                  onClick={() => setCaptureMode("desktop")}
                  disabled={busy}
                >
                  🖥️ Layar penuh
                </button>
                <button
                  className={`chip ${captureMode === "window" ? "active" : ""}`}
                  onClick={() => setCaptureMode("window")}
                  disabled={busy}
                >
                  🪟 Jendela app
                </button>
              </div>
            </div>
            {captureMode === "window" && (
              <input
                className="watch-text"
                placeholder="Judul jendela persis (mis. nama app pemutar)"
                value={windowTitle}
                onChange={(e) => setWindowTitle(e.target.value)}
                disabled={busy}
              />
            )}

            <div className="match-divider">Deteksi momen (pilih satu atau lebih)</div>

            {/* API */}
            <label className="split-check">
              <input type="checkbox" checked={useApi} onChange={(e) => setUseApi(e.target.checked)} disabled={busy} />
              <span>📡 API skor langsung (paling presisi untuk gol)</span>
            </label>
            {useApi && (
              <div className="match-indent">
                <input
                  className="watch-text"
                  placeholder="ID fixture pertandingan (dari penyedia API skor)"
                  value={apiFixtureId}
                  onChange={(e) => setApiFixtureId(e.target.value)}
                  disabled={busy}
                />
                {caps && !caps.apiConfigured && (
                  <div className="match-hint warn">
                    ⚠️ <code>SCORE_API_KEY</code> belum diatur di <code>server/.env</code> — deteksi API akan dilewati.
                  </div>
                )}
              </div>
            )}

            {/* Suara */}
            <label className="split-check">
              <input
                type="checkbox"
                checked={useAudio}
                onChange={(e) => setUseAudio(e.target.checked)}
                disabled={busy || !hasAudioDevices}
              />
              <span>🔊 Lonjakan suara (riuh/teriakan) — butuh perangkat audio loopback</span>
            </label>
            {useAudio && (
              <div className="match-indent">
                <select
                  className="watch-text"
                  value={audioDevice}
                  onChange={(e) => setAudioDevice(e.target.value)}
                  disabled={busy}
                >
                  <option value="">— pilih perangkat audio —</option>
                  {caps?.audioDevices?.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
                <div className="match-hint">
                  Untuk menangkap suara <b>dari aplikasi pemutar</b> (bukan mikrofon), aktifkan
                  "Stereo Mix" atau pasang <b>VB-Audio Cable</b>, lalu pilih di sini.
                </div>
              </div>
            )}

            {/* OCR */}
            <label className="split-check">
              <input
                type="checkbox"
                checked={useOcr}
                onChange={(e) => setUseOcr(e.target.checked)}
                disabled={busy || !caps?.ocrAvailable}
              />
              <span>
                🔢 Perubahan skor via OCR papan skor {caps && !caps.ocrAvailable && "(tesseract belum terpasang)"}
              </span>
            </label>
            {useOcr && (
              <div className="match-indent match-region">
                {["x", "y", "w", "h"].map((k) => (
                  <label key={k} className="match-region-field">
                    {k.toUpperCase()}
                    <input
                      type="number"
                      value={region[k]}
                      onChange={(e) => setRegion((r) => ({ ...r, [k]: Number(e.target.value) }))}
                      disabled={busy}
                    />
                  </label>
                ))}
                <div className="match-hint">Posisi & ukuran (px) kotak papan skor di layar.</div>
              </div>
            )}

            <div className="match-divider">Hasil</div>
            <div className="match-row">
              <div className="live-presets">
                <button
                  className={`chip ${output === "raw" ? "active" : ""}`}
                  onClick={() => setOutput("raw")}
                  disabled={busy}
                >
                  💾 Simpan highlight
                </button>
                <button
                  className={`chip ${output === "clip" ? "active" : ""}`}
                  onClick={() => setOutput("clip")}
                  disabled={busy}
                >
                  ✨ Jadikan klip 9:16
                </button>
              </div>
            </div>
            {output === "clip" && (
              <div className="match-hint">
                Highlight diproses pipeline penuh (transkrip + 9:16 + caption) — butuh audio terekam.
              </div>
            )}

            {error && <div className="error-text">{error}</div>}

            <button className="btn btn-primary btn-big" onClick={start} disabled={busy}>
              {busy ? "Memulai..." : "🔴 Mulai pantau & rekam"}
            </button>
          </div>

          {/* ===== Daftar sesi ===== */}
          {sessions.length > 0 && (
            <div className="watch-list">
              {sessions.map((s) => (
                <div key={s.id} className={`match-item ${s.isRunning ? "is-live" : ""}`}>
                  <div className="match-item-head">
                    <div>
                      <span className="watch-item-label">{s.title}</span>
                      <div className="watch-item-meta">
                        {s.isRunning ? (
                          <span className="watch-status checking">● Merekam {timeAgo(s.startedAt)}</span>
                        ) : s.state === "error" ? (
                          <span className="watch-status error" title={s.lastError || ""}>⚠️ Error</span>
                        ) : (
                          <span className="watch-status">⏹️ Berhenti</span>
                        )}
                        <span className="muted">
                          · {s.stats?.clips || 0} klip · {s.output === "clip" ? "→ 9:16" : "highlight"}
                        </span>
                      </div>
                    </div>
                    <div className="watch-item-actions">
                      {s.isRunning ? (
                        <>
                          <button className="watch-icon-btn" title="Tes klip sekarang" onClick={() => test(s)}>🎬</button>
                          <button className="watch-icon-btn" title="Berhenti" onClick={() => stop(s)}>⏹️</button>
                        </>
                      ) : (
                        <button className="watch-icon-btn" title="Mulai lagi" onClick={() => startAgain(s)}>▶️</button>
                      )}
                      <button className="watch-icon-btn" title="Hapus" onClick={() => remove(s)}>🗑️</button>
                    </div>
                  </div>

                  {s.lastError && <div className="watch-err">{s.lastError}</div>}
                  {s.notes?.length > 0 && (
                    <div className="match-notes">{s.notes.slice(-3).map((n, i) => <div key={i}>• {n}</div>)}</div>
                  )}

                  {s.events?.length > 0 && (
                    <div className="match-events">
                      {s.events.slice(0, 6).map((e) => (
                        <div key={e.id} className="match-event">
                          <span className="match-event-reason">{REASON_LABEL[e.reason] || e.reason}</span>
                          <span className="match-event-detail">{e.detail}</span>
                          {e.status === "capturing" && <span className="muted">⏳ memotong…</span>}
                          {e.status === "error" && <span className="watch-status error" title={e.error}>⚠️</span>}
                          {e.status === "done" && e.fileUrl && (
                            <a className="match-event-link" href={e.fileUrl} target="_blank" rel="noreferrer">⬇️ klip</a>
                          )}
                          {e.projectId && (
                            <a className="match-event-link" href={`/project/${e.projectId}`}>→ project</a>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
