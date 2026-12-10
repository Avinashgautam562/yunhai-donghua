/**
 * Watch preferences and playback positions, kept in this browser (localStorage).
 * Positions are per episode, so "resume where you left off" works for guests and members alike.
 */

const PROGRESS_KEY = "yunhai:progress:v1";
const AUTOPLAY_KEY = "yunhai:autoplay-next:v1";
const THEATRE_KEY = "yunhai:theatre:v1";
const MAX_SAVED = 300; // keep the newest positions only

type Saved = { t: number; d: number; at: number };

function readAll(): Record<string, Saved> {
  try {
    return JSON.parse(localStorage.getItem(PROGRESS_KEY) ?? "{}") ?? {};
  } catch {
    return {};
  }
}

const key = (mediaId: number, episode: number) => `${mediaId}:${episode}`;

/** Where to start: a saved position, unless it's in the first 30 s or the last 90 s (then from the start). */
export function resumeAt(mediaId: number, episode: number): number {
  const p = readAll()[key(mediaId, episode)];
  if (!p || p.t < 30 || (p.d > 0 && p.t > p.d - 90)) return 0;
  return Math.floor(p.t);
}

export function saveProgress(
  mediaId: number,
  episode: number,
  t: number,
  d: number,
) {
  if (!Number.isFinite(t) || t <= 0) return;
  // in the last 90 s it counts as watched: nothing to resume (also stops a final save re-adding it)
  if (Number.isFinite(d) && d > 0 && t > d - 90)
    return clearProgress(mediaId, episode);
  try {
    const all = readAll();
    all[key(mediaId, episode)] = { t, d: Number.isFinite(d) ? d : 0, at: Date.now() };
    const entries = Object.entries(all);
    const kept =
      entries.length > MAX_SAVED
        ? Object.fromEntries(
            entries.sort((a, b) => b[1].at - a[1].at).slice(0, MAX_SAVED),
          )
        : all;
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(kept));
  } catch {}
}

/** Finished: forget the position, so it starts from the beginning next time. */
export function clearProgress(mediaId: number, episode: number) {
  try {
    const all = readAll();
    delete all[key(mediaId, episode)];
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(all));
  } catch {}
}

function readFlag(k: string, fallback: boolean) {
  try {
    const v = localStorage.getItem(k);
    return v == null ? fallback : v === "1";
  } catch {
    return fallback;
  }
}
function writeFlag(k: string, on: boolean) {
  try {
    localStorage.setItem(k, on ? "1" : "0");
  } catch {}
}

export const autoplayNext = () => readFlag(AUTOPLAY_KEY, true);
export const setAutoplayNext = (on: boolean) => writeFlag(AUTOPLAY_KEY, on);
export const theatreMode = () => readFlag(THEATRE_KEY, false);
export const setTheatreMode = (on: boolean) => writeFlag(THEATRE_KEY, on);

export const clock = (sec: number) => {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${r}` : `${m}:${r}`;
};
