import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { getAiredHistory, getHomeData, getMedia, getMediaBatch, type Media } from "./anilist";
import {
  displayEpisode,
  expandSchedule,
  getStore,
  STORE_TAG,
  type Store,
} from "./store";
import {
  adminDb,
  getEpisodeSources,
  getArrivals,
  getSourceIndex,
  sourcesAdminEnabled,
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

  // newest aired episode of each show, then only the ones that don't play here yet ("aired, coming to Yunhai")
  const seen = new Set<number>();
  const aired = schedule
    .filter((a) => a.airingAt <= now)
    .sort((a, b) => b.airingAt - a.airingAt)
    .filter((a) =>
      seen.has(a.media.id) ? false : (seen.add(a.media.id), true),
    );
  const waiting = aired.filter((a) => !a.playable);
  const lags = await uploadLags(store, waiting.map((a) => a.media.id));
  const coming = waiting
    .map((a) => {
      const lag = lags.get(a.media.id);
      return {
        ...a,
        /** Shows with earlier episodes here are the ones whose official channel uploads them. */
        onYunhai: Boolean(index[a.media.id]?.length),
        /** ms; from this show's usual delay between airing in China and the free official upload. */
        expectedAt: lag == null ? null : (a.airingAt + lag * DAY) * 1000,
      };
    })
    // likely soonest first: a known date, then shows that do come to Yunhai, then the rest
    .sort(
      (a, b) =>
        Number(b.expectedAt != null) - Number(a.expectedAt != null) ||
        Number(b.onYunhai) - Number(a.onYunhai) ||
        b.airingAt - a.airingAt,
    )
    .slice(0, 12);

  const recent = await newEpisodes(index, 12);
  const recentMedia = new Map(
    (await getMediaBatch(recent.map((r) => r.mediaId)).catch(() => [])).map((m) => [m.id, m]),
  );
  const newOnYunhai = recent
    .filter((r) => recentMedia.has(r.mediaId))
    .map((r) => ({
      media: recentMedia.get(r.mediaId)!,
      episode: r.episode,
      addedAt: Math.floor(Date.parse(r.addedAt) / 1000),
    }));

  // hero: shows that play on Yunhai first (they get a Watch button), from the trending and popular lists
  const heroPool = [...home.hero, ...home.trending, ...home.allTime, ...home.topRated].filter(
    (m, i, all) => m.bannerImage && all.findIndex((x) => x.id === m.id) === i,
  );
  const hero = [
    ...heroPool.filter((m) => index[m.id]?.length),
    ...heroPool.filter((m) => !index[m.id]?.length),
  ].slice(0, 6);

  // AniList orders these lists; shows that play on Yunhai go first, keeping AniList's order within each group
  const playableFirst = <T extends Media>(list: T[]) => [
    ...list.filter((m) => index[m.id]?.length),
    ...list.filter((m) => !index[m.id]?.length),
  ];

  return {
    ...home,
    trending: playableFirst(home.trending),
    topRated: playableFirst(home.topRated),
    allTime: playableFirst(home.allTime),
    /** Shows with at least one episode on Yunhai, among the homepage lists. */
    onYunhai: [...home.trending, ...home.topRated, ...home.allTime]
      .filter((m) => index[m.id]?.length)
      .map((m) => m.id),
    hero: hero.map((m) => ({
      ...withNext(m, store, now),
      // newest episode that plays on Yunhai, if any
      watchEpisode: index[m.id]?.at(-1)?.episode ?? null,
    })),
    schedule,
    coming,
    newOnYunhai,
  };
}

/**
 * "New on Yunhai": new episodes, not a backfill of old ones. Official uploads of the last 14 days (YouTube publish
 * time, from the importer) that play here, newest episode per show, ordered by when they arrived on Yunhai.
 */
async function newEpisodes(index: Index, limit: number) {
  if (!sourcesAdminEnabled) return [];
  const since = new Date(Date.now() - 14 * DAY * 1000).toISOString();
  const { data, error } = await adminDb()
    .from("import_items")
    .select("media_id,episode")
    .eq("status", "added")
    .gte("published_at", since)
    .order("published_at", { ascending: false })
    .limit(400);
  if (error) {
    console.error("[home] new episodes:", error.message);
    return [];
  }
  const newest = new Map<number, number>();
  for (const r of (data ?? []) as { media_id: number | null; episode: number | null }[]) {
    if (r.media_id == null || r.episode == null || !has(index, r.media_id, r.episode)) continue;
    if (r.episode > (newest.get(r.media_id) ?? 0)) newest.set(r.media_id, r.episode);
  }
  const pairs = [...newest.entries()].sort((a, b) => a[0] - b[0]);
  const arrived = await getArrivals(pairs);
  return pairs
    .map(([mediaId, episode]) => ({ mediaId, episode, addedAt: arrived[`${mediaId}:${episode}`] }))
    .filter((r) => r.addedAt)
    .sort((a, b) => b.addedAt.localeCompare(a.addedAt))
    .slice(0, limit);
}

/**
 * Typical days from airing in China to the free official upload, per show: the median over its episodes of the
 * last 70 days that the importer added (YouTube publish time vs. AniList air time). Shows with no data are left out.
 */
async function uploadLags(store: Store, ids: number[]) {
  const out = new Map<number, number>();
  if (!ids.length || !sourcesAdminEnabled) return out;
  const history = await getAiredHistory(ids).catch(() => []);
  const airedAt = new Map(
    history.map((a) => [`${a.mediaId}:${displayEpisode(store, a.mediaId, a.episode)}`, a.airingAt]),
  );
  const { data, error } = await adminDb()
    .from("import_items")
    .select("media_id,episode,published_at")
    .in("media_id", ids)
    .eq("status", "added")
    .not("published_at", "is", null)
    .order("published_at", { ascending: false })
    .limit(500);
  if (error) {
    console.error("[home] upload lags:", error.message);
    return out;
  }
  const byShow = new Map<number, number[]>();
  for (const r of (data ?? []) as { media_id: number; episode: number; published_at: string }[]) {
    const at = airedAt.get(`${r.media_id}:${r.episode}`);
    if (at == null) continue;
    const days = (Date.parse(r.published_at) / 1000 - at) / DAY;
    if (days > -1 && days < 120) byShow.set(r.media_id, [...(byShow.get(r.media_id) ?? []), days]);
  }
  for (const [id, lags] of byShow) {
    lags.sort((a, b) => a - b);
    out.set(id, Math.max(0, lags[Math.floor(lags.length / 2)]));
  }
  return out;
}

/** Where an episode stands on Yunhai. */
export type Availability = "available" | "aired" | "upcoming";

export type PlannedEpisode = {
  episode: number;
  status: Availability;
  /** Air time when known (AniList keeps the most recent ones; manual schedules know them all). */
  airingAt: number | null;
};

export type EpisodePlan = {
  /** Newest first: upcoming, then aired (available or not). */
  list: PlannedEpisode[];
  /** Episodes that have aired, in the site's numbering. */
  aired: number;
  /** Aired episodes with at least one active video on Yunhai. */
  available: number;
  /** Episodes still to air, when the total is known; null when AniList doesn't know the total. */
  upcoming: number | null;
  total: number | null;
};

const MAX_LISTED = 500;

/**
 * Aired / available / upcoming episodes for one show, from AniList (or the admin's manual schedule)
 * plus the active rows in episode_sources. Nothing is invented: an episode is "available" only when
 * a video exists, and "aired" only when AniList or the schedule says it has aired (or a video exists).
 */
function planEpisodes(
  media: Media & { recentEpisodes: { episode: number; airingAt: number }[] },
  store: Store,
  index: Index,
  now: number,
): EpisodePlan {
  const id = media.id;
  const settings = store.shows[id] ?? {};
  const offset = settings.offset ?? 0;
  const first = Math.max(1, 1 + offset);
  const dates = new Map<number, number>();
  let lastAired = 0;

  if (settings.schedule) {
    const s = settings.schedule;
    const step = s.intervalDays * DAY;
    lastAired = s.anchorEpisode + Math.floor((now - s.anchorAt) / step);
    for (const e of expandSchedule(s, now - 60 * step, now + 2 * step))
      dates.set(e.episode, e.airingAt);
  } else {
    for (const e of media.recentEpisodes)
      dates.set(displayEpisode(store, id, e.episode), e.airingAt);
    if (media.status === "FINISHED" && media.episodes)
      lastAired = displayEpisode(store, id, media.episodes);
    else if (media.recentEpisodes.length)
      lastAired = displayEpisode(store, id, media.recentEpisodes[0].episode);
    else if (media.nextAiringEpisode)
      lastAired = displayEpisode(
        store,
        id,
        media.nextAiringEpisode.episode - 1,
      );
  }

  const videos = new Set((index[id] ?? []).map((e) => e.episode));
  // a video can only exist for an episode that has aired, even if AniList lags behind
  lastAired = Math.max(lastAired, ...videos, 0);

  const next = nextFor(media, store, now);
  if (next) dates.set(next.episode, next.airingAt);
  const total = media.episodes
    ? Math.max(displayEpisode(store, id, media.episodes), lastAired)
    : null;
  const lastListed = Math.max(total ?? 0, next?.episode ?? 0, lastAired);

  const numbers = new Set<number>(videos);
  for (let n = lastListed; n >= first && numbers.size < MAX_LISTED; n--)
    numbers.add(n);
  const list = [...numbers]
    .sort((a, b) => b - a)
    .map((episode): PlannedEpisode => ({
      episode,
      status: videos.has(episode)
        ? "available"
        : episode <= lastAired
          ? "aired"
          : "upcoming",
      airingAt: dates.get(episode) ?? null,
    }));

  const aired =
    Math.max(0, lastAired - first + 1) +
    [...videos].filter((v) => v < first).length;
  return {
    list,
    aired,
    available: videos.size,
    upcoming: total !== null ? Math.max(0, total - lastAired) : null,
    total,
  };
}

/** Yunhai lists Chinese animation; another country's entry gets a page only if it somehow has videos here. */
function listed(
  media: { id: number; countryOfOrigin?: string | null },
  index: Record<number, unknown[]>,
) {
  const c = media.countryOfOrigin;
  return !c || c === "CN" || c === "TW" || Boolean(index[media.id]?.length);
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
  if (!media || !listed(media, index)) return null;
  const now = Math.floor(Date.now() / 1000);

  /** Episodes that can be watched on Yunhai, newest first. */
  const episodes = [...(index[id] ?? [])].sort((a, b) => b.episode - a.episode);

  return {
    media: withNext(media, store, now),
    episodes,
    plan: planEpisodes(media, store, index, now),
  };
}

export async function getWatchView(id: number, episode: number) {
  "use cache";
  cacheTag(STORE_TAG, SOURCES_TAG);
  cacheLife("hours");

  const [media, index, store] = await Promise.all([
    getMedia(id),
    getSourceIndex(),
    getStore(),
  ]);
  if (!media) return null;
  const episodes = index[id] ?? [];
  const i = episodes.findIndex((e) => e.episode === episode);
  if (i === -1) return null;
  const sources = await getEpisodeSources(id, episode);
  if (!sources.length) return null;
  const next = episodes[i + 1] ?? null;
  return {
    media,
    episode,
    sources,
    prev: episodes[i - 1] ?? null,
    next,
    episodes,
    // nothing newer on Yunhai yet: what has aired in China, and when it usually turns up here
    coming: next ? null : await comingNext(media, store, episodes, episode),
  };
}

export type Coming = {
  /** Aired in China, not on Yunhai yet (site numbering). */
  aired: { episode: number; airedAt: number; expectedAt: number | null } | null;
  /** The next episode still to air in China. */
  upcoming: { episode: number; airsAt: number } | null;
  /** Typical days from airing in China to the free official upload, for this show. */
  lagDays: number | null;
};

/**
 * After the newest episode on Yunhai: the next one that aired in China, and an estimate of when the official
 * channel posts it free, from this show's own history (air time on AniList vs. upload time on YouTube).
 */
async function comingNext(
  media: Media & { recentEpisodes: { episode: number; airingAt: number }[] },
  store: Store,
  onSite: EpisodeSummary[],
  episode: number,
): Promise<Coming | null> {
  const offset = store.shows[media.id]?.offset ?? 0;
  const have = new Set(onSite.map((e) => e.episode));
  const airedAt = new Map(
    media.recentEpisodes.map((a) => [a.episode + offset, a.airingAt * 1000]),
  );
  const firstMissing = [...airedAt.keys()]
    .filter((ep) => ep > episode && !have.has(ep))
    .sort((a, b) => a - b)[0];
  const upcoming = media.nextAiringEpisode
    ? {
        episode: media.nextAiringEpisode.episode + offset,
        airsAt: media.nextAiringEpisode.airingAt * 1000,
      }
    : null;
  if (firstMissing == null && !upcoming) return null;

  let lagDays: number | null = null;
  if (sourcesAdminEnabled) {
    const { data } = await adminDb()
      .from("import_items")
      .select("episode,published_at")
      .eq("media_id", media.id)
      .eq("status", "added")
      .in("episode", [...airedAt.keys()]);
    const lags = ((data ?? []) as { episode: number; published_at: string | null }[])
      .map((r) =>
        r.published_at
          ? (Date.parse(r.published_at) - (airedAt.get(r.episode) ?? NaN)) / 86400_000
          : NaN,
      )
      .filter((d) => Number.isFinite(d) && d > -1 && d < 120)
      .sort((a, b) => a - b);
    if (lags.length >= 2) lagDays = Math.max(0, lags[Math.floor(lags.length / 2)]);
  }
  const aired =
    firstMissing == null
      ? null
      : {
          episode: firstMissing,
          airedAt: airedAt.get(firstMissing)!,
          expectedAt:
            lagDays == null
              ? null
              : airedAt.get(firstMissing)! + lagDays * 86400_000,
        };
  return { aired, upcoming, lagDays };
}
