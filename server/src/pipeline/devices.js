import ffmpegPath from "ffmpeg-static";
import { run } from "../lib/exec.js";

/**
 * Daftar nama perangkat audio dshow (untuk dropdown UI). ffmpeg menulis daftar ini
 * ke stderr lalu keluar dengan kode error (karena input "dummy"); itu wajar, jadi
 * kita tetap mem-parsing keluarannya meski run() melempar.
 */
export async function listDshowAudioDevices() {
  let text = "";
  try {
    const out = await run(
      ffmpegPath,
      ["-hide_banner", "-f", "dshow", "-list_devices", "true", "-i", "dummy"],
      { timeoutMs: 15000 }
    );
    text = out.stderr + out.stdout;
  } catch (err) {
    text = String(err?.message || "");
  }

  const devices = [];
  let inAudio = false;
  for (const line of text.split(/\r\n|\r|\n/)) {
    // Penanda kategori (format ffmpeg lama maupun baru).
    if (/DirectShow audio devices/i.test(line)) {
      inAudio = true;
      continue;
    }
    if (/DirectShow video devices/i.test(line)) {
      inAudio = false;
      continue;
    }
    const m = line.match(/"([^"]+)"\s*(?:\(audio\))?/);
    if (!m) continue;
    if (line.includes("(audio)") || (inAudio && !line.includes("Alternative name"))) {
      const name = m[1];
      if (name && !devices.includes(name)) devices.push(name);
    }
  }
  return devices;
}
