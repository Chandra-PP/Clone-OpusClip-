import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, mediaUrl, formatDuration } from "../api.js";
import ClipCard from "../components/ClipCard.jsx";

const STAGES = [
  ["downloading", "Unduh video"],
  ["extracting", "Ekstrak audio"],
  ["transcribing", "Transkripsi"],
  ["analyzing", "Analisis AI"],
  ["rendering", "Render klip"],
];

const SPLIT_STAGES = [
  ["preparing", "Menyiapkan video"],
  ["transcribing", "Transkripsi caption"],
  ["rendering", "Render klip portrait"],
];

export default function ProjectPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [project, setProject] = useState(null);
  const [notFound, setNotFound] = useState(false);
  const [showTranscript, setShowTranscript] = useState(false);

  useEffect(() => {
    let alive = true;
    let timer = null;
    const load = async () => {
      try {
        const data = await api.getProject(id);
        if (!alive) return;
        setProject(data);
        if (data.status === "processing" || data.status === "queued") {
          timer = setTimeout(load, 2000);
        }
      } catch {
        if (alive) setNotFound(true);
      }
    };
    load();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [id]);

  if (notFound)
    return (
      <div className="page-pad">
        <p>Project tidak ditemukan.</p>
        <Link to="/">← Kembali</Link>
      </div>
    );
  if (!project) return <div className="page-pad muted">Memuat...</div>;

  const processing = project.status === "processing" || project.status === "queued";
  const stages =
    project.mode === "split"
      ? project.captions
        ? SPLIT_STAGES
        : SPLIT_STAGES.filter(([key]) => key !== "transcribing")
      : STAGES;
  const stageIndex = stages.findIndex(([key]) => key === project.stage);

  async function handleDelete() {
    if (!confirm("Hapus project ini beserta semua klipnya?")) return;
    await api.deleteProject(project.id);
    navigate("/");
  }

  return (
    <div className="page-pad">
      <div className="project-head">
        <Link to="/" className="back-link">← Beranda</Link>
        <h1 className="project-page-title">{project.title}</h1>
        <div className="project-head-meta">
          <span>{formatDuration(project.duration)}</span>
          {project.sourceUrl && (
            <a href={project.sourceUrl} target="_blank" rel="noreferrer">
              Sumber ↗
            </a>
          )}
          {project.analysisEngine && (
            <span className="chip chip-outline">
              {project.analysisEngine === "claude"
                ? "AI: Claude"
                : project.analysisEngine === "deepseek"
                  ? "AI: DeepSeek"
                  : project.analysisEngine === "openai"
                    ? "AI: Lokal"
                    : "AI: Heuristik"}
            </span>
          )}
          <button className="btn btn-ghost btn-sm" onClick={handleDelete}>
            🗑️ Hapus
          </button>
        </div>
      </div>

      {processing && (
        <div className="pipeline-card">
          <div className="pipeline-title">
            {project.stageLabel}... {Math.round(project.progress)}%
          </div>
          <div className="progress-track big">
            <div className="progress-fill" style={{ width: `${project.progress}%` }} />
          </div>
          <ol className="stage-list">
            {stages.map(([key, label], i) => (
              <li
                key={key}
                className={
                  i < stageIndex ? "stage done" : i === stageIndex ? "stage active" : "stage"
                }
              >
                {i < stageIndex ? "✓" : i === stageIndex ? "●" : "○"} {label}
              </li>
            ))}
          </ol>
          <p className="muted">
            Halaman ini akan ter-update otomatis. Transkripsi dan render berjalan di komputer Anda,
            jadi kecepatannya tergantung spesifikasi CPU.
          </p>
        </div>
      )}

      {project.status === "error" && (
        <div className="banner banner-error">
          ❌ {project.error}
        </div>
      )}

      {project.status === "done" && (
        <>
          <h2 className="clips-heading">
            {project.clips.length} klip dihasilkan
          </h2>
          <div className="clips-grid">
            {project.clips.map((clip, i) => (
              <ClipCard key={clip.id} projectId={project.id} clip={clip} rank={i + 1} />
            ))}
          </div>

          {project.transcript && (
            <div className="transcript-section">
              <button
                className="btn btn-ghost"
                onClick={() => setShowTranscript((v) => !v)}
              >
                {showTranscript ? "Sembunyikan transkrip" : "Lihat transkrip lengkap"}
              </button>
              {showTranscript && (
                <div className="transcript-box">
                  {project.transcript.segments.map((seg, i) => (
                    <p key={i}>
                      <span className="muted">[{formatDuration(seg.start)}]</span> {seg.text}
                    </p>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
