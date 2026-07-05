async function handle(res) {
  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const body = await res.json();
      if (body?.error) message = body.error;
    } catch {
      // bukan JSON
    }
    throw new Error(message);
  }
  return res.status === 204 ? null : res.json();
}

export const api = {
  system: () => fetch("/api/system").then(handle),
  listProjects: () => fetch("/api/projects").then(handle),
  getProject: (id) => fetch(`/api/projects/${id}`).then(handle),
  createFromUrl: (url, customPrompt, viralLocale) =>
    fetch("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url, customPrompt, viralLocale }),
    }).then(handle),
  createFromLive: (url, minutes) =>
    fetch("/api/projects/live", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url, minutes }),
    }).then(handle),
  uploadFile: (file, customPrompt, viralLocale) => {
    const form = new FormData();
    form.append("video", file);
    if (customPrompt) form.append("customPrompt", customPrompt);
    if (viralLocale) form.append("viralLocale", viralLocale);
    return fetch("/api/projects/upload", { method: "POST", body: form }).then(handle);
  },
  createSplit: ({
    video,
    clipCount,
    captions,
    background,
    badgeTitle,
    watermarkText,
    logo,
    partBadge,
    partStart,
  }) => {
    const form = new FormData();
    form.append("video", video);
    form.append("clipCount", String(clipCount));
    form.append("captions", String(captions));
    form.append("partBadge", String(partBadge));
    form.append("partStart", String(partStart));
    if (badgeTitle) form.append("badgeTitle", badgeTitle);
    if (watermarkText) form.append("watermarkText", watermarkText);
    if (background) form.append("background", background);
    if (logo) form.append("logo", logo);
    return fetch("/api/projects/split", { method: "POST", body: form }).then(handle);
  },
  createFocus: ({ video, url, zoom, follow, aiAnalyze, visionCamera, customPrompt }) => {
    const form = new FormData();
    if (video) form.append("video", video);
    if (url) form.append("url", url);
    form.append("zoom", String(zoom));
    form.append("follow", String(follow));
    form.append("aiAnalyze", String(aiAnalyze));
    form.append("visionCamera", String(visionCamera));
    if (customPrompt) form.append("customPrompt", customPrompt);
    return fetch("/api/projects/focus", { method: "POST", body: form }).then(handle);
  },
  deleteProject: (id) => fetch(`/api/projects/${id}`, { method: "DELETE" }).then(handle),

  // ── Auto-pantau akun (X / TikTok) ──
  monitorConfig: () => fetch("/api/watchers/config").then(handle),
  listWatchers: () => fetch("/api/watchers").then(handle),
  addWatcher: ({ url, label, maxPerCheck }) =>
    fetch("/api/watchers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url, label, maxPerCheck }),
    }).then(handle),
  updateWatcher: (id, patch) =>
    fetch(`/api/watchers/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    }).then(handle),
  deleteWatcher: (id) => fetch(`/api/watchers/${id}`, { method: "DELETE" }).then(handle),
  checkWatcher: (id) => fetch(`/api/watchers/${id}/check`, { method: "POST" }).then(handle),
  checkAllWatchers: () => fetch("/api/watchers/check-all", { method: "POST" }).then(handle),

  // ── Auto-rekam pertandingan (instant replay) ──
  sessionCapabilities: () => fetch("/api/sessions/capabilities").then(handle),
  listSessions: () => fetch("/api/sessions").then(handle),
  createSession: (body) =>
    fetch("/api/sessions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).then(handle),
  startSession: (id) => fetch(`/api/sessions/${id}/start`, { method: "POST" }).then(handle),
  stopSession: (id) => fetch(`/api/sessions/${id}/stop`, { method: "POST" }).then(handle),
  testTrigger: (id) => fetch(`/api/sessions/${id}/test-trigger`, { method: "POST" }).then(handle),
  deleteSession: (id) => fetch(`/api/sessions/${id}`, { method: "DELETE" }).then(handle),
};

export function mediaUrl(projectId, relPath) {
  return `/media/${projectId}/${relPath}`;
}

export function formatDuration(seconds) {
  if (seconds == null) return "--:--";
  const s = Math.round(seconds);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, "0")}`;
}
