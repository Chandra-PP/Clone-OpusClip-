import { useEffect, useState } from "react";
import { api } from "../api.js";

export default function SystemBanner() {
  const [status, setStatus] = useState(null);

  useEffect(() => {
    api.system().then(setStatus).catch(() => {});
  }, []);

  if (!status) return null;

  const warnings = [];
  if (!status.whisper?.ok) {
    warnings.push(
      "Whisper lokal belum siap - install Python lalu jalankan `pip install faster-whisper`. Tanpa ini transkripsi & caption tidak bisa jalan."
    );
  }
  const activeAi = status.ai?.active;
  if (activeAi ? activeAi === "heuristic" : !status.claude?.ok) {
    warnings.push(
      "Provider AI belum dikonfigurasi di server/.env (isi ANTHROPIC_API_KEY, atau OPENAI_BASE_URL + OPENAI_MODEL untuk router lokal) - deteksi highlight memakai heuristik sederhana (kualitas lebih rendah)."
    );
  }
  if (!status.ffmpeg?.ok) {
    warnings.push("FFmpeg tidak ditemukan - jalankan ulang `npm install` di folder server.");
  }
  if (!warnings.length) return null;

  return (
    <div className="banner">
      {warnings.map((w) => (
        <div key={w}>⚠️ {w}</div>
      ))}
    </div>
  );
}
