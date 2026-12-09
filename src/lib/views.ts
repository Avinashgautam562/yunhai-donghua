import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { getHomeData, getMedia, getMediaBatch, type Media } from "./anilist";
import {
  displayEpisode,
  expandSchedule,
  getStore,
  STORE_TAG,
  type Store,
} from "./store";
import {
  getEpisodeSources,
  getSourceIndex,
  SOURCES_TAG,
  type EpisodeSummary,
} from "./sources";

export type ViewAiring = {
  episode: number;
  airingAt: number;
  media: Media;
  manual: boolean;
  /** At least one active video server for this episode. */
  playable: boolean;
};

type Index = Record<number, EpisodeSummary[]>;
const has = (index: Index, mediaId: number, episode: number) =>
  Boolean(index[mediaId]?.some((e) => e.episode === episode));

const DAY = 86400;

/** Next upcoming episode, preferring the admin's manual schedule over AniList. */
function nextFor(
  media: Pick<Media, "id" | "nextAiringEpisode">,
  store: Store,
  now: number,
) {
  const manual = store.shows[media.id]?.schedule;
  if (manual) {
    const [next] = expandSchedule(manual, now + 1, now + 400 * DAY);
    return next ?? null;
  }
  const n = media.nextAiringEpisode;
  return n
    ? {
        episode: displayEpisode(store, media.id, n.episode),
        airingAt: n.airingAt,
      }
    : null;
}

function withNext<T extends Media>(m: T, store: Store, now: number): T {
  return { ...m, nextAiringEpisode: nextFor(m, store, now) };
}

export async function getHomeView() {
  "use cache";
  cacheTag(STORE_TAG, SOURCES_TAG);
  cacheLife("hours");

  const [home, store, index] = await Promise.all([
    getHomeData(),
    getStore(),
    getSourceIndex(),
  ]);
  const now = Math.floor(Date.now() / 1000);
  const from = now - 10 * DAY;
  const to = now + 9 * DAY;

  const manualIds = Object.entries(store.shows)
    .filter(([, s]) => s.schedule)
    .map(([id]) => Number(id));

  const known = new Map<number, Media>();
  for (const a of home.schedule) known.set(a.media.id, a.media);
  const missing = manualIds.filter((id) => !known.has(id));
  for (const m of await getMediaBatch(missing)) known.set(m.id, m);

  const schedule: ViewAiring[] = home.schedule
    .filter((a) => !store.shows[a.media.id]?.schedule)
    .map((a) => {
      const episode = displayEpisode(store, a.media.id, a.episode);
      return {
        episode,
        airingAt: a.airingAt,
        media: a.media,
        manual: false,
        playable: has(index, a.media.id, episode),
      };
    });

  for (const id of manualIds) {
    const media = known.get(id);
    if (!media) continue;
    for (const o of expandSchedule(store.shows[id].schedule!, from, to)) {
      schedule.push({
        ...o,
        media,
        manual: true,
        playable: has(index, id, o.episode),
      });
    }
  }
  schedule.sort((a, b) => a.airingAt - b.airingAt);

  const seen = new Set<number>();
  const latest = schedule
    .filter((a) => a.airingAt <= now)
    .sort((a, b) => b.airingAt - a.airingAt)
    .filter((a) =>
      seen.has(a.media.id) ? false : (seen.add(a.media.id), true),
    )
    .slice(0, 16);

  return {
    ...home,
    hero: home.hero.map((m) => ({
      ...withNext(m, store, now),
      // newest episode that plays on Yunhai, if any
      watchEpisode: index[m.id]?.at(-1)?.episode ?? null,
    })),
    schedule,
    latest,
  };
}

export async function getShowView(id: number) {
  "use cache";
  cacheTag(STORE_TAG, SOURCES_TAG);
  cacheLife("hours");

  const [media, store, index] = await Promise.all([
    getMedia(id),
    getStore(),
    getSourceIndex(),
  ]);
  if (!media) return null;
  const now = Math.floor(Date.now() / 1000);
  const settings = store.shows[id] ?? {};

  const recent = settings.schedule
    ? expandSchedule(
        settings.schedule,
        now - 12 * settings.schedule.intervalDays * DAY,
        now,
      ).reverse()
    : media.recentEpisodes.map((e) => ({
        episode: displayEpisode(store, id, e.episode),
        airingAt: e.airingAt,
      }));

  /** Episodes that can be watched on Yunhai, newest first. */
  const episodes = [...(index[id] ?? [])].sort((a, b) => b.episode - a.episode);

  return {
    media: withNext(media, store, now),
    recent: recent.map((e) => ({ ...e, playable: has(index, id, e.episode) })),
    episodes,
  };
}

export async function getWatchView(id: number, episode: number) {
  "use cache";
  cacheTag(STORE_TAG, SOURCES_TAG);
  cacheLife("hours");

  const [media, index] = await Promise.all([getMedia(id), getSourceIndex()]);
  if (!media) return null;
  const episodes = index[id] ?? [];
  const i = episodes.findIndex((e) => e.episode === episode);
  if (i === -1) return null;
  const sources = await getEpisodeSources(id, episode);
  if (!sources.length) return null;
  return {
    media,
    episode,
    sources,
    prev: episodes[i - 1] ?? null,
    next: episodes[i + 1] ?? null,
    episodes,
  };
}
