import fs from "node:fs";
import path from "node:path";
import { run } from "../lib/exec.js";
import { FFMPEG, makeThumbnail, makeTitledThumbnail, buildTitleOverlay } from "./media.js";
import { buildAss, FONT_FILE } from "./captions.js";
import { THUMB_TITLE, THUMB_ACCENT, VIDEO_TITLE, VIDEO_TITLE_SECONDS } from "../config.js";

/**
 * Render satu klip: potong, ubah ke 9:16 (1080x1920), bakar caption karaoke,
 * lalu buat thumbnail. Mengembalikan { file, thumbnail }.
 */
export async function renderClip({ sourceFile, transcript, clip, index, projectDir, onProgress }) {
  const clipsDir = path.join(projectDir, "clips");
  fs.mkdirSync(clipsDir, { recursive: true });

  const name = `clip-${String(index + 1).padStart(2, "0")}`;
  const assFile = path.join(clipsDir, `${name}.ass`);
  const outFile = path.join(clipsDir, `${name}.mp4`);
  const thumbFile = path.join(clipsDir, `${name}.jpg`);
  const duration = clip.end - clip.start;
  const title = clip.title || clip.hook || `Klip ${index + 1}`;
  const hasFont = fs.existsSync(FONT_FILE);

  fs.writeFileSync(assFile, buildAss(transcript, clip.start, clip.end), "utf8");

  // Font caption disalin ke folder klip agar libass menemukannya via fontsdir=.
  if (hasFont) {
    const fontTarget = path.join(clipsDir, path.basename(FONT_FILE));
    if (!fs.existsSync(fontTarget)) fs.copyFileSync(FONT_FILE, fontTarget);
  }

  // Judul dibakar ke VIDEO (banner atas) hanya di detik-detik awal sebagai hook.
  let vf = `scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,ass=${name}.ass:fontsdir=.`;
  let overlayCleanup = () => {};
  if (VIDEO_TITLE && hasFont) {
    const overlay = buildTitleOverlay({
      title,
      dir: clipsDir,
      baseName: name,
      fontName: path.basename(FONT_FILE),
      accent: THUMB_ACCENT,
      showSeconds: Math.min(VIDEO_TITLE_SECONDS, Math.max(1.5, duration - 0.5)),
    });
    if (overlay.vf) {
      vf += "," + overlay.vf;
      overlayCleanup = overlay.cleanup;
    }
  }

  // ffmpeg dijalankan dengan cwd=clipsDir agar filter ass= cukup pakai nama file
  // (path absolut Windows bermasalah di string filter ffmpeg).
  try {
    await run(FFMPEG, [
      "-y",
      "-ss", clip.start.toFixed(3),
      "-t", duration.toFixed(3),
      "-i", sourceFile,
      "-vf", vf,
      "-c:v", "libx264",
      "-preset", "veryfast",
      "-crf", "21",
      "-c:a", "aac",
      "-b:a", "128k",
      "-movflags", "+faststart",
      `${name}.mp4`,
    ], {
      cwd: clipsDir,
      onLine: (line) => {
        if (!onProgress) return;
        const m = line.match(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/);
        if (m) {
          const seconds = +m[1] * 3600 + +m[2] * 60 + +m[3];
          onProgress(Math.min(99, (seconds / duration) * 100));
        }
      },
    });
  } finally {
    overlayCleanup();
  }

  // Thumbnail: bila diaktifkan & font tersedia, bakar judul ke frame BERSIH dari
  // video sumber (tanpa caption). Jika gagal, fallback ke thumbnail polos dari klip.
  const useTitle = THUMB_TITLE && hasFont;
  let titledOk = false;
  if (useTitle) {
    try {
      await makeTitledThumbnail({
        sourceFile,
        dir: clipsDir,
        outName: `${name}.jpg`,
        title,
        atSecond: clip.start + duration / 2,
        fontName: path.basename(FONT_FILE),
        accent: THUMB_ACCENT,
      });
      titledOk = true;
    } catch (err) {
      console.warn(`[render] thumbnail berjudul gagal untuk ${name}, pakai polos:`, err?.message || err);
    }
  }
  if (!titledOk) {
    await makeThumbnail(outFile, thumbFile, Math.min(1, duration / 2));
  }

  return {
    file: `clips/${name}.mp4`,
    thumbnail: `clips/${name}.jpg`,
  };
}
