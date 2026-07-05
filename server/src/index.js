import express from "express";
import cors from "cors";
import fs from "node:fs";
import { PORT, PROJECTS_DIR, UPLOADS_DIR, SESSIONS_DIR } from "./config.js";
import { recoverInterrupted } from "./lib/store.js";
import { recoverSessions } from "./lib/sessions.js";
import projectsRouter from "./routes/projects.js";
import systemRouter from "./routes/system.js";
import watchersRouter from "./routes/watchers.js";
import sessionsRouter from "./routes/sessions.js";
import { startMonitor } from "./pipeline/monitor.js";

fs.mkdirSync(PROJECTS_DIR, { recursive: true });
fs.mkdirSync(UPLOADS_DIR, { recursive: true });
fs.mkdirSync(SESSIONS_DIR, { recursive: true });
recoverInterrupted();
recoverSessions();

const app = express();
app.use(cors());
app.use(express.json());

app.use("/api/projects", projectsRouter);
app.use("/api/system", systemRouter);
app.use("/api/watchers", watchersRouter);
app.use("/api/sessions", sessionsRouter);

// File hasil (video sumber, klip, thumbnail) disajikan dari folder storage
app.use("/media", express.static(PROJECTS_DIR));
// Highlight mentah hasil auto-rekam pertandingan
app.use("/clips", express.static(SESSIONS_DIR));

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: String(err?.message || err) });
});

app.listen(PORT, () => {
  console.log(`[server] ClipForge API berjalan di http://localhost:${PORT}`);
  // Mulai penjadwal auto-pantau akun X/TikTok (no-op bila MONITOR_AUTOSTART=false).
  startMonitor();
});
