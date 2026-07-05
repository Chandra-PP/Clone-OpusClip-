import { useState } from "react";
import { mediaUrl, formatDuration } from "../api.js";

function scoreColor(score) {
  if (score >= 80) return "#22c55e";
  if (score >= 60) return "#eab308";
  return "#f97316";
}

export default function ClipCard({ projectId, clip, rank }) {
  const [copied, setCopied] = useState(false);
  const videoSrc = mediaUrl(projectId, clip.file);
  const hashtags = (clip.hashtags ?? []).map((h) => `#${h}`).join(" ");

  function copyCaption() {
    const text = [clip.title, clip.summary, hashtags].filter(Boolean).join("\n\n");
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }

  return (
    <div className="clip-card">
      <div className="clip-video-wrap">
        <video
          src={videoSrc}
          poster={mediaUrl(projectId, clip.thumbnail)}
          controls
          preload="none"
        />
        {clip.virality != null && (
          <span
            className="virality-badge"
            style={{ background: scoreColor(clip.virality) }}
            title={clip.viralityReason}
          >
            {clip.virality}
          </span>
        )}
        <span className="chip chip-dark clip-rank">#{rank}</span>
      </div>
      <div className="clip-body">
        <div className="clip-title" title={clip.title}>{clip.title}</div>
        <div className="clip-sub muted">
          {formatDuration(clip.start)} → {formatDuration(clip.end)} · {formatDuration(clip.duration)}
        </div>
        {clip.summary && <p className="clip-summary">{clip.summary}</p>}
        {clip.viralityReason && (
          <p className="clip-reason muted" title={clip.viralityReason}>
            💡 {clip.viralityReason}
          </p>
        )}
        {hashtags && <p className="clip-hashtags">{hashtags}</p>}
        <div className="clip-actions">
          <a className="btn btn-primary btn-sm" href={videoSrc} download={`${clip.title}.mp4`}>
            ⬇️ Download
          </a>
          <button className="btn btn-ghost btn-sm" onClick={copyCaption}>
            {copied ? "✓ Tersalin" : "📋 Salin caption"}
          </button>
        </div>
      </div>
    </div>
  );
}
