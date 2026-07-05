import {
  AUDIO_THRESHOLD_DB,
  AUDIO_SUSTAIN_MS,
  AUDIO_BASELINE_SECONDS,
  TRIGGER_COOLDOWN_SECONDS,
} from "../../config.js";

/**
 * Detektor lonjakan suara untuk momen heboh (gol/teriakan komentator/riuh penonton).
 *
 * Membaca loudness momentary (M, satuan LUFS dari ebur128). Memelihara baseline
 * (median jendela bergerak) lalu memicu bila loudness melampaui baseline + ambang
 * selama durasi sustain — dengan cooldown agar satu momen tak memicu berkali-kali.
 *
 * Murni in-memory & deterministik agar mudah diuji tanpa audio sungguhan.
 */
export function createAudioDetector({
  thresholdDb = AUDIO_THRESHOLD_DB,
  sustainMs = AUDIO_SUSTAIN_MS,
  baselineSec = AUDIO_BASELINE_SECONDS,
  cooldownMs = TRIGGER_COOLDOWN_SECONDS * 1000,
  onTrigger,
  now = () => Date.now(),
} = {}) {
  let samples = []; // { t, m }
  let aboveSince = null;
  let lastTrigger = -Infinity;

  function feed(lufs) {
    const t = now();
    // Hening total ebur128 = -70..-120; abaikan agar tak merusak baseline.
    if (!Number.isFinite(lufs) || lufs <= -70) {
      aboveSince = null;
      return;
    }
    samples.push({ t, m: lufs });
    const cut = t - baselineSec * 1000;
    if (samples.length > 4 && samples[0].t < cut) {
      samples = samples.filter((s) => s.t >= cut);
    }

    // Butuh sedikit riwayat sebelum mulai memicu.
    if (samples.length < 8) return;
    const baseline = median(samples.map((s) => s.m));

    if (lufs >= baseline + thresholdDb) {
      if (aboveSince == null) aboveSince = t;
      if (t - aboveSince >= sustainMs && t - lastTrigger >= cooldownMs) {
        lastTrigger = t;
        aboveSince = null;
        onTrigger?.({
          reason: "audio",
          detail: `Lonjakan suara +${(lufs - baseline).toFixed(1)} dB (riuh/teriakan)`,
        });
      }
    } else {
      aboveSince = null;
    }
  }

  return { feed };
}

function median(arr) {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}
