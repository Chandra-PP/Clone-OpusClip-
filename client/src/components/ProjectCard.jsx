import { Link } from "react-router-dom";
import { mediaUrl, formatDuration } from "../api.js";

export default function ProjectCard({ project, onDelete }) {
  const processing = project.status === "processing" || project.status === "queued";

  return (
    <div className="project-card">
      <Link to={`/project/${project.id}`} className="project-thumb">
        {project.thumbnail ? (
          <img src={mediaUrl(project.id, project.thumbnail)} alt={project.title} loading="lazy" />
        ) : (
          <div className="thumb-placeholder">🎬</div>
        )}
        {project.status === "done" && (
          <span className="chip chip-dark">{project.clipCount} klip</span>
        )}
        {project.status === "error" && <span className="chip chip-error">Gagal</span>}
        {processing && (
          <span className="chip chip-dark">{Math.round(project.progress)}%</span>
        )}
      </Link>
      <div className="project-meta">
        <Link to={`/project/${project.id}`} className="project-title" title={project.title}>
          {project.title}
        </Link>
        <div className="project-sub">
          <span>{formatDuration(project.duration)}</span>
          <span>·</span>
          <span>{new Date(project.createdAt).toLocaleDateString("id-ID")}</span>
          <button
            className="icon-btn"
            title="Hapus project"
            onClick={() => onDelete(project.id)}
          >
            🗑️
          </button>
        </div>
        {processing && (
          <div className="progress-track">
            <div className="progress-fill" style={{ width: `${project.progress}%` }} />
          </div>
        )}
      </div>
    </div>
  );
}
