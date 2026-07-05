import fs from "node:fs";
import path from "node:path";
import { run } from "../lib/exec.js";
import { FFMPEG, makeThumbnail } from "./media.js";
import { buildAss, FONT_FILE } from "./captions.js";
import {
  REELS_FG_HEIGHT,
  REELS_BLUR,
  REELS_BADGE_COLOR,
  REELS_TITLE_FONTSIZE,
  REELS_PART_FONTSIZE,
  REELS_WATERMARK_FONTSIZE,
  REELS_WATERMARK_LOGO_WIDTH,
} from "../config.js";

const FONT_BASENAME = path.basename(FONT_FILE);

/** Bangun satu filter drawtext (teks dibaca dari file agar bebas masalah escaping). */
function drawText({ textfile, fontfile, fontsize, fontcolor, boxcolor, boxborderw, x, y }) {
  const opts = [
    `textfile=${textfile}`,
    fontfile ? `fontfile=${fontfile}` : null,
    "expansion=none",
    `fontsize=${fontsize}`,
    `fontcolor=${fontcolor}`,
    "box=1",
    `boxcolor=${boxcolor}`,
    `boxborderw=${boxborderw}`,
    `x=${x}`,
    `y=${y}`,
  ]
    .filter(Boolean)
    .join(":");
  return `drawtext=${opts}`;
}

/**
 * Render satu segmen video landscape menjadi 9:16 (1080x1920) untuk Reels/Shorts/TikTok.
 *
 * Tata letak: video utama diperbesar dan ditaruh di tengah; area atas-bawah diisi
 * background blur dari video itu sendiri ATAU sebuah gambar. Tidak ada deteksi wajah.
 * Opsional ditambah overlay: badge judul (atas), badge "Part N" (bawah), watermark
 * teks/logo (pojok kiri-atas), dan caption karaoke (bila `transcript` diberi).
 *
 * @returns {{file:string, thumbnail:string}} path relatif terhadap folder project.
 */
export async function renderPortraitSegment({
  sourceFile,
  projectDir,
  index,
  start,
  duration,
  bgMode,
  bgImage,
  transcript,
  badgeTitle,
  partLabel,
  watermarkText,
  watermarkLogoPath,
  onProgress,
}) {
  const clipsDir = path.join(projectDir, "clips");
  fs.mkdirSync(clipsDir, { recursive: true });

  const name = `clip-${String(index + 1).padStart(2, "0")}`;
  const outName = `${name}.mp4`;
  const outFile = path.join(clipsDir, outName);
  const thumbFile = path.join(clipsDir, `${name}.jpg`);

  const fgHeight = Math.round(REELS_FG_HEIGHT / 2) * 2; // pastikan genap (libx264)

  const wantsFont =
    !!transcript || !!badgeTitle || !!partLabel || (!!watermarkText && !watermarkLogoPath);
  const fontReady = wantsFont && fs.existsSync(FONT_FILE);
  if (fontReady) {
    // Font disalin ke folder klip agar ffmpeg menemukannya via path relatif (cwd=clipsDir),
    // menghindari masalah path absolut Windows (C:\...) di dalam string filter.
    const fontTarget = path.join(clipsDir, FONT_BASENAME);
    if (!fs.existsSync(fontTarget)) fs.copyFileSync(FONT_FILE, fontTarget);
  }
  const fontArg = fontReady ? FONT_BASENAME : null;

  // Caption karaoke opsional: tulis .ass dengan waktu relatif terhadap awal segmen.
  let assFilter = "";
  if (transcript) {
    const assName = `${name}.ass`;
    fs.writeFileSync(
      path.join(clipsDir, assName),
      buildAss(transcript, start, start + duration),
      "utf8"
    );
    assFilter = `,ass=${assName}:fontsdir=.`;
  }

  // Overlay teks (badge judul, Part N, watermark teks). Tiap teks ditulis ke file.
  let textFilters = "";
  if (badgeTitle) {
    const tf = `${name}-title.txt`;
    fs.writeFileSync(path.join(clipsDir, tf), badgeTitle, "utf8");
    textFilters +=
      "," +
      drawText({
        textfile: tf,
        fontfile: fontArg,
        fontsize: REELS_TITLE_FONTSIZE,
        fontcolor: "white",
        boxcolor: `${REELS_BADGE_COLOR}@0.92`,
        boxborderw: 24,
        x: "(w-text_w)/2",
        y: 150,
      });
  }
  if (partLabel) {
    const pf = `${name}-part.txt`;
    fs.writeFileSync(path.join(clipsDir, pf), partLabel, "utf8");
    textFilters +=
      "," +
      drawText({
        textfile: pf,
        fontfile: fontArg,
        fontsize: REELS_PART_FONTSIZE,
        fontcolor: "white",
        boxcolor: `${REELS_BADGE_COLOR}@0.92`,
        boxborderw: 22,
        x: "(w-text_w)/2",
        y: "h-text_h-150",
      });
  }
  if (watermarkText && !watermarkLogoPath) {
    const wf = `${name}-wm.txt`;
    fs.writeFileSync(path.join(clipsDir, wf), watermarkText, "utf8");
    textFilters +=
      "," +
      drawText({
        textfile: wf,
        fontfile: fontArg,
        fontsize: REELS_WATERMARK_FONTSIZE,
        fontcolor: "black",
        boxcolor: "white@0.9",
        boxborderw: 14,
        x: 40,
        y: 170,
      });
  }

  // Susun input ffmpeg + indeksnya secara dinamis (background gambar & logo opsional).
  const inputArgs = ["-ss", start.toFixed(3), "-t", duration.toFixed(3), "-i", sourceFile];
  let nextIdx = 1;
  let bgIdx = null;
  let logoIdx = null;
  if (bgMode === "image" && bgImage) {
    inputArgs.push("-i", bgImage);
    bgIdx = nextIdx++;
  }
  if (watermarkLogoPath) {
    inputArgs.push("-i", watermarkLogoPath);
    logoIdx = nextIdx++;
  }

  // Komposisi dasar: background (gambar atau blur) + video utama di tengah.
  let chain;
  if (bgIdx != null) {
    chain =
      `[${bgIdx}:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1[bg];` +
      `[0:v]scale=-2:${fgHeight}[fg];` +
      `[bg][fg]overlay=(W-w)/2:(H-h)/2`;
  } else {
    chain =
      `[0:v]split=2[bgsrc][fgsrc];` +
      `[bgsrc]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=${REELS_BLUR}:2,setsar=1[bg];` +
      `[fgsrc]scale=-2:${fgHeight}[fg];` +
      `[bg][fg]overlay=(W-w)/2:(H-h)/2`;
  }
  // Caption + badge teks dibakar di atas komposisi.
  chain += assFilter + textFilters;

  // Watermark logo (PNG) di-overlay paling akhir di pojok kiri-atas.
  if (logoIdx != null) {
    chain +=
      `[base];` +
      `[${logoIdx}:v]scale=${REELS_WATERMARK_LOGO_WIDTH}:-1[wm];` +
      `[base][wm]overlay=40:150[v]`;
  } else {
    chain += `[v]`;
  }

  const args = [
    "-y",
    ...inputArgs,
    "-filter_complex", chain,
    "-map", "[v]",
    "-map", "0:a?",
    "-c:v", "libx264",
    "-preset", "veryfast",
    "-crf", "21",
    "-c:a", "aac",
    "-b:a", "128k",
    "-movflags", "+faststart",
    outName,
  ];

  await run(FFMPEG, args, {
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

  await makeThumbnail(outFile, thumbFile, Math.min(1, duration / 2));

  return {
    file: `clips/${name}.mp4`,
    thumbnail: `clips/${name}.jpg`,
  };
}
