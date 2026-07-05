import {
  SCORE_API_URL,
  SCORE_API_KEY,
  SCORE_API_KEY_HEADER,
  SCORE_API_POLL_SECONDS,
} from "../../config.js";

/**
 * Pemantau event pertandingan via API skor langsung. Default mengikuti bentuk
 * API-Football (api-sports.io v3): GET /fixtures/events?fixture=<id> dengan header
 * key, lalu mengabarkan event GOL/KARTU baru.
 *
 * Karena format tiap penyedia berbeda, parser dibuat defensif: mengenali bentuk
 * { response: [ { time:{elapsed}, team:{name}, player:{name}, type, detail } ] }.
 * Set SCORE_API_URL/SCORE_API_KEY_HEADER untuk penyedia lain berbasis bentuk serupa.
 *
 * onEvent({ reason:'api', detail }) dipanggil untuk tiap event baru (gol = pemicu klip).
 */
export function createScoreApiPoller({ fixtureId, onEvent, onError }) {
  if (!SCORE_API_KEY) {
    return { start() {}, stop() {}, enabled: false, reason: "SCORE_API_KEY belum diatur" };
  }
  if (!fixtureId) {
    return { start() {}, stop() {}, enabled: false, reason: "ID fixture pertandingan belum diisi" };
  }

  const seen = new Set();
  let timer = null;
  let stopped = false;
  let primed = false; // pemanggilan pertama hanya merekam baseline (tak memicu klip dari event lama)

  async function poll() {
    try {
      const url = `${SCORE_API_URL}/fixtures/events?fixture=${encodeURIComponent(fixtureId)}`;
      const res = await fetch(url, { headers: { [SCORE_API_KEY_HEADER]: SCORE_API_KEY } });
      if (!res.ok) throw new Error(`API skor HTTP ${res.status}`);
      const data = await res.json();
      const events = Array.isArray(data?.response) ? data.response : [];

      for (const ev of events) {
        const key = eventKey(ev);
        if (seen.has(key)) continue;
        seen.add(key);
        if (!primed) continue; // lewati event yang sudah ada saat sesi dimulai

        const type = String(ev?.type || "").toLowerCase();
        const who = [ev?.player?.name, ev?.team?.name].filter(Boolean).join(" · ");
        const minute = ev?.time?.elapsed != null ? `${ev.time.elapsed}'` : "";
        if (type === "goal") {
          onEvent?.({ reason: "api", detail: `⚽ GOL ${minute} ${who}`.trim() });
        } else if (type === "card") {
          onEvent?.({ reason: "api", detail: `🟨 ${ev?.detail || "Kartu"} ${minute} ${who}`.trim() });
        }
      }
      primed = true;
    } catch (err) {
      onError?.(String(err?.message || err));
    } finally {
      if (!stopped) timer = setTimeout(poll, SCORE_API_POLL_SECONDS * 1000);
    }
  }

  return {
    enabled: true,
    start() {
      stopped = false;
      poll();
    },
    stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
    },
  };
}

function eventKey(ev) {
  return [
    ev?.time?.elapsed,
    ev?.time?.extra,
    ev?.type,
    ev?.detail,
    ev?.player?.id ?? ev?.player?.name,
  ].join("|");
}
