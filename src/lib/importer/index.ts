import "server-only";
import { notifyNewEpisodes, type NewEpisode } from "../push";
import { gql } from "../anilist";
import { mapLimit } from "../admin-data";
import { getStore } from "../store";
import { adminDb } from "../sources";
import { linkEpisodes } from "../model/link";
import { youtube } from "../providers/youtube";
import {
  EPISODE_LENGTH,
  IMPORT_CHANNELS,
  LENGTH_EXCEPTIONS,
  type ImportChannel,
} from "./channels";
import {
  baseName,
  englishSeason,
  normName,
  parseTitleFor,
  type ParsedTitle,
} from "./parse";
import {
  readImports,
  readSettings,
  updateImports,
  type ChannelRun,
  type ImportItem,
  type ImportRun,
  type ImportState,
} from "./state";
import {
  playability,
  regionNote,
  videoDetails,
  type VideoInfo,
} from "./youtube-api";

/**
 * Imports full episodes from official YouTube channels as episode servers.
 * - No API key: each channel's public feed (its ~15 newest uploads).
 * - YOUTUBE_API_KEY set: the channel's whole uploads list the first time, then only new uploads.
 * Confident matches are added; anything uncertain waits on /admin/import for a decision.
 */

export const hasYoutubeKey = () => Boolean(process.env.YOUTUBE_API_KEY);

type Upload = { videoId: string; title: string; publishedAt: string | null };

async function fromFeed(ch: ImportChannel): Promise<Upload[]> {
  const res = await fetch(
    `https://www.youtube.com/feeds/videos.xml?channel_id=${ch.id}`,
    {
      signal: AbortSignal.timeout(10000),
    },
  );
  if (!res.ok) throw new Error(`${ch.name}: feed answered ${res.status}`);
  const xml = await res.text();
  const decode = (s: string) =>
    s
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'");
  return [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].flatMap(([, e]) => {
    const videoId = e.match(/<yt:videoId>([^<]+)/)?.[1];
    const title = e.match(/<title>([^<]*)/)?.[1];
    return videoId && title
      ? [
          {
            videoId,
            title: decode(title),
            publishedAt: e.match(/<published>([^<]+)/)?.[1] ?? null,
          },
        ]
      : [];
  });
}

/** Uploads via the YouTube Data API, newest first. Stops early once a whole page is already known. */
async function fromApi(
  ch: ImportChannel,
  known: Record<string, ImportItem>,
  full: boolean,
  maxPages?: number,
): Promise<Upload[]> {
  const key = process.env.YOUTUBE_API_KEY!;
  const playlist = `UU${ch.id.slice(2)}`; // every channel's "uploads" playlist
  const out: Upload[] = [];
  let pageToken = "";
  for (let page = 0; page < (maxPages ?? (full ? 500 : 4)); page++) {
    const url = new URL("https://www.googleapis.com/youtube/v3/playlistItems");
    url.search = new URLSearchParams({
      part: "snippet",
      playlistId: playlist,
      maxResults: "50",
      key,
      ...(pageToken ? { pageToken } : {}),
    }).toString();
    const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
    const body = (await res.json()) as {
      error?: { message: string };
      nextPageToken?: string;
      items?: {
        snippet: {
          title: string;
          publishedAt: string;
          resourceId: { videoId: string };
        };
      }[];
    };
    if (!res.ok)
      throw new Error(
        `${ch.name}: YouTube API: ${body.error?.message ?? res.status}`,
      );
    const items = (body.items ?? []).map((i) => ({
      videoId: i.snippet.resourceId.videoId,
      title: i.snippet.title,
      publishedAt: i.snippet.publishedAt,
    }));
    out.push(...items);
    if (!full && items.every((i) => known[i.videoId])) break;
    if (!body.nextPageToken) break;
    pageToken = body.nextPageToken;
  }
  return out;
}

type Candidate = {
  id: number;
  status: string | null;
  episodes: number | null;
  /** Usual episode length in minutes. */
  duration: number | null;
  title: {
    native: string | null;
    romaji: string | null;
    english: string | null;
  };
  synonyms: string[];
  nextAiringEpisode: { episode: number } | null;
  startDate: { year: number | null };
};

/** "牧神记5" / "牧神记 第五季" → 5; the bare name → 1; anything else → null. */
const CN_NUM: Record<string, number> = {
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
  十: 10,
};
function seasonOf(native: string, key: string): number | null {
  const n = normName(native);
  if (n === key) return 1;
  if (!n.startsWith(key)) return null;
  const rest = n.slice(key.length);
  if (/^\d{1,2}$/.test(rest)) return Number(rest);
  const zh = rest.match(/^第([一二三四五六七八九十])季$/)?.[1];
  return zh ? CN_NUM[zh] : null;
}

export class AniListUnavailable extends Error {}

const SEARCH_QUERY = `query ($s: String) { Page(perPage: 25) { media(search: $s, type: ANIME, countryOfOrigin: "CN") {
  id status episodes duration title { native romaji english } synonyms nextAiringEpisode { episode } startDate { year } } } }`;

/**
 * AniList search, paced for its rate limit (one request at a time, ~80 a minute) and retried.
 * A failure throws AniListUnavailable instead of looking like "no such show".
 */
let aniQueue: Promise<unknown> = Promise.resolve();
function aniSearch(s: string): Promise<Candidate[]> {
  const run = aniQueue.then(async () => {
    for (let attempt = 0; ; attempt++) {
      try {
        const d = await gql<{ Page: { media: Candidate[] } }>(SEARCH_QUERY, {
          s,
        });
        await new Promise((r) => setTimeout(r, 750));
        return d.Page.media;
      } catch (e) {
        if (attempt >= 3)
          throw new AniListUnavailable(
            `AniList didn't answer (${e instanceof Error ? e.message.slice(0, 80) : e}). Retried next run.`,
          );
        await new Promise((r) => setTimeout(r, 5000 * (attempt + 1)));
      }
    }
  });
  aniQueue = run.catch(() => {});
  return run;
}

const showTitleOf = (m: Candidate) =>
  m.title.english ?? m.title.romaji ?? m.title.native ?? `#${m.id}`;

type Match = { show: Candidate; episode: number; unsure?: string };

/**
 * The AniList entry, and its own episode number, for "<name> episode N".
 * Platforms often number straight through (牧神记 第111话) while AniList has one entry per season
 * (牧神记, 牧神记2 … 牧神记5, 26 each), so N is walked through the seasons in order.
 */
async function findShow(
  name: string,
  english: string | null,
  episode: number,
  cache: Map<string, Promise<Candidate[]>>,
): Promise<Match | null> {
  const key = normName(name);
  if (!cache.has(key))
    cache.set(
      key,
      (async () => {
        const search = aniSearch;
        // AniList's search misses "星河至尊第二季" (no space), so also search the base name
        const base = baseName(name);
        const byName = [
          ...(await search(name)),
          ...(base && base !== name ? await search(base) : []),
        ].filter((m, i, all) => all.findIndex((x) => x.id === m.id) === i);
        let found = byName.filter(
          (m) => m.title.native && seasonOf(m.title.native, key) != null,
        );
        if (!found.length)
          found = byName.filter((m) =>
            m.synonyms.some((s) => normName(s) === key),
          );
        if (!found.length && english) {
          const en = normName(english);
          found = (await search(english)).filter((m) =>
            [m.title.english, m.title.romaji, ...m.synonyms].some(
              (t) => t && normName(t) === en,
            ),
          );
        }
        return found;
      })(),
    );
  const family = await cache.get(key)!;
  if (!family.length) return null;
  if (family.length === 1) return { show: family[0], episode };

  const seasons = family
    .map((m) => ({
      m,
      n: m.title.native ? seasonOf(m.title.native, key) : null,
    }))
    .filter((x): x is { m: Candidate; n: number } => x.n != null)
    .sort((a, b) => a.n - b.n);
  const nums = seasons.map((x) => x.n);
  if (!seasons.length || new Set(nums).size !== nums.length)
    return {
      show: family[0],
      episode,
      unsure: "Several AniList entries share this name. Pick the right one.",
    };
  let before = 0;
  for (const [i, x] of seasons.entries()) {
    const last = i === seasons.length - 1;
    if (last || (x.m.episodes != null && episode <= before + x.m.episodes))
      return { show: x.m, episode: episode - before };
    if (x.m.episodes == null)
      return {
        show: x.m,
        episode,
        unsure: `${showTitleOf(x.m)} has no episode count on AniList, so later seasons can't be worked out.`,
      };
    before += x.m.episodes;
  }
  return null;
}

const titlesOf = (m: Candidate) =>
  [m.title.english, m.title.romaji, ...m.synonyms].filter((t): t is string =>
    Boolean(t),
  );

/**
 * An English-only title ("The Great Ruler 2", "Against the Gods II"): match AniList's English/romaji names and
 * synonyms, season by season. These channels number episodes within a season, so the number is kept as is.
 * Several entries for the same season: the one whose usual episode length fits the video is suggested, for review.
 */
async function findShowEnglish(
  english: string,
  episode: number,
  videoMinutes: number | null,
  cache: Map<string, Promise<Candidate[]>>,
): Promise<Match | null> {
  const search = (s: string) => {
    const k = `en:${normName(s)}`;
    if (!cache.has(k)) cache.set(k, aniSearch(s));
    return cache.get(k)!;
  };
  const { base, season } = englishSeason(english);
  const full = normName(english);
  const b = normName(base);
  const pool = [
    ...(await search(english)),
    ...(base !== english ? await search(base) : []),
  ].filter((m, i, all) => all.findIndex((x) => x.id === m.id) === i);
  const exact = pool.filter((m) =>
    titlesOf(m).some((t) => normName(t) === full),
  );
  if (exact.length === 1) return { show: exact[0], episode };
  const bySeason = pool.filter((m) =>
    titlesOf(m).some((t) => {
      const e = englishSeason(t);
      return normName(e.base) === b && e.season === season;
    }),
  );
  if (bySeason.length === 1) return { show: bySeason[0], episode };
  const several = bySeason.length > 1 ? bySeason : exact;
  if (!several.length) return null;
  const names = several.map((m) => `${showTitleOf(m)} (#${m.id})`).join(", ");
  const fits =
    videoMinutes != null
      ? several.filter(
          (m) =>
            m.duration != null &&
            videoMinutes / m.duration >= 0.75 &&
            videoMinutes / m.duration <= 1.33,
        )
      : [];
  return fits.length === 1
    ? {
        show: fits[0],
        episode,
        unsure: `Several AniList entries match “${english}” (${names}); ${showTitleOf(fits[0])} was picked because its episode length fits. Confirm.`,
      }
    : {
        show: several[0],
        episode,
        unsure: `Several AniList entries match “${english}”: ${names}. Pick the right one.`,
      };
}

/** The AniList show for a parsed title, using the channel's own naming habits. */
async function matchShow(
  p: Extract<ParsedTitle, { kind: "episode" }>,
  ch: ImportChannel,
  videoMinutes: number | null,
  cache: Map<string, Promise<Candidate[]>>,
): Promise<Match | null> {
  if (ch.parser === "default")
    return findShow(p.name, p.english, p.episode, cache);
  if (ch.parser === "iqiyiAsia")
    return findShowEnglish(p.name, p.episode, videoMinutes, cache);
  // iQIYI writes the 2nd yearly season as "大主宰年番2", which AniList calls "大主宰 第二季"
  const zhName = p.name.replace(/\s*年番\s*(\d{1,2})$/, " 第$1季");
  const zh = await findShow(zhName, null, p.episode, cache);
  const en = p.english
    ? await findShowEnglish(p.english, p.episode, videoMinutes, cache)
    : null;
  if (!zh) return en;
  // a straight-through number walked to a later season: the English (franchise) name naturally matches
  // season 1, so that isn't a disagreement; numberingDoubt() sends it to review instead
  const walked = zh.episode !== p.episode;
  if (en && !walked && !en.unsure && !zh.unsure && en.show.id !== zh.show.id)
    return {
      ...zh,
      unsure: `The Chinese name points to ${showTitleOf(zh.show)} (#${zh.show.id}) but the English name to ${showTitleOf(en.show)} (#${en.show.id}). Check which is right.`,
    };
  return zh;
}

/**
 * New channels: numbers that had to be worked out are never published without a look.
 * (Youku and Bilibili keep the original behaviour.)
 */
function numberingDoubt(
  ch: ImportChannel,
  p: Extract<ParsedTitle, { kind: "episode" }>,
  match: Match,
  title: string,
): string | null {
  if (ch.parser === "default") return null;
  if (match.episode !== p.episode)
    return `Numbered straight through: the channel's EP${p.episode} works out to episode ${match.episode} of ${title} by AniList's season counts. Check the number, then approve.`;
  if (ch.parser === "iqiyi" && /年番/.test(p.name))
    return `iQIYI numbers 年番 shows straight on from earlier seasons, so EP${p.episode} may not be episode ${p.episode} of ${title}. Check against the episode list, then approve with “Always use this show” ticked: the difference is remembered for this channel.`;
  return null;
}

/** Is the video's length right for one episode of this show? null = fine, otherwise the reason to review it. */
function lengthProblem(
  seconds: number,
  ch: ImportChannel,
  mediaId: number,
  show: Candidate | null,
): string | null {
  const min = seconds / 60;
  const shown = `${Math.round(min)} min`;
  const exc = LENGTH_EXCEPTIONS[mediaId];
  if (exc) {
    if (exc.min != null && min < exc.min)
      return `${shown}: shorter than this show's set minimum (${exc.min} min).`;
    if (exc.max != null && min > exc.max)
      return `${shown}: longer than this show's set maximum (${exc.max} min).`;
    return null;
  }
  if (show?.duration) {
    if (min < show.duration * EPISODE_LENGTH.lowFactor)
      return `${shown}, but episodes of ${showTitleOf(show)} usually run ${show.duration} min: may be a clip or preview.`;
    if (min > show.duration * EPISODE_LENGTH.highFactor)
      return `${shown}, but episodes of ${showTitleOf(show)} usually run ${show.duration} min: may be several episodes.`;
    return null;
  }
  const max = ch.length?.max ?? EPISODE_LENGTH.maxNoInfo;
  return min > max
    ? `${shown} and AniList has no usual episode length: may be several episodes.`
    : null;
}

/**
 * Save a server for an episode. "duplicate" when that video is already a server there (nothing is changed).
 * `info`: YouTube details already fetched (null = looked up and not found); undefined = look them up here.
 * Without an API key only the oEmbed check runs, as before.
 */
export async function saveImported(
  item: Pick<ImportItem, "videoId" | "channelId" | "language">,
  mediaId: number,
  episode: number,
  info?: VideoInfo | null,
): Promise<"added" | "duplicate" | { error: string }> {
  let v = info;
  if (v === undefined && hasYoutubeKey()) {
    try {
      v = (await videoDetails([item.videoId])).get(item.videoId) ?? null;
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
  }
  if (v !== undefined) {
    const ok = playability(v ?? undefined);
    // "review" (unlisted) is fine here: either a person approved it, or the importer already sent it to review
    if (!ok.ok && ok.action === "wait") return { error: ok.reason };
  }
  const res = await youtube.resolve(item.videoId);
  if (!res.ok) return { error: res.error };
  const ch = IMPORT_CHANNELS.find((c) => c.id === item.channelId);
  const { error } = await adminDb()
    .from("episode_sources")
    .insert({
      media_id: mediaId,
      episode,
      provider: "youtube",
      video_id: res.source.videoId,
      embed_url: res.source.embedUrl,
      label: ch?.label ?? "Official",
      language: item.language ?? "Chinese",
      is_active: true,
      is_default: false, // only an admin picks a default; the channel priority orders the rest
      sort_order: ch?.priority ?? 0,
      title: (v?.title ?? res.source.title)?.slice(0, 300) ?? null,
      uploader: (v?.channelTitle ?? res.source.uploader)?.slice(0, 200) ?? null,
      uploader_url: res.source.uploaderUrl?.slice(0, 500) ?? null,
      thumbnail: res.source.thumbnail,
      ...(v
        ? {
            made_for_kids: v.madeForKids,
            region_allowed: v.regionAllowed,
            region_blocked: v.regionBlocked,
            checked_at: new Date().toISOString(),
          }
        : {}),
    });
  if (error?.code === "23505") return "duplicate";
  if (error) return { error: error.message };
  return "added";
}

/** Key for ImportSettings.episodeShift. */
export const shiftKey = (channelId: string, name: string) =>
  `${channelId}:${normName(name)}`;

/** Has this upload been decided for good, or should this run look at it (again)? */
function needsLook(prev: ImportItem | undefined, recheckReview: boolean) {
  // added, skipped or rejected: decided. Waiting ones are retried every run (they may have gone public);
  // ones in review are re-matched about once a week (AniList may have added the show), or when asked.
  if (!prev) return true;
  if (prev.status === "waiting") return true;
  if (prev.status !== "pending") return false;
  return (
    recheckReview || Date.now() - Date.parse(prev.updatedAt) >= 7 * 86400_000
  );
}

/** YouTube says titles and other API data may be kept 30 days unless refreshed: clear old titles of settled uploads. */
const TITLE_DAYS = 30;
export function clearOldTitles(s: ImportState): number {
  const cutoff = Date.now() - TITLE_DAYS * 86400_000;
  let n = 0;
  for (const it of Object.values(s.items))
    if (
      it.title &&
      ["added", "skipped", "rejected"].includes(it.status) &&
      Date.parse(it.updatedAt) < cutoff
    ) {
      it.title = "";
      n++;
    }
  return n;
}

/**
 * One import pass over every channel. Returns what happened.
 * `dryRun`: decide everything but write nothing (no servers, no import record); the decisions are returned.
 */
export async function runImport(
  opts: {
    recheckReview?: boolean;
    /** Decide everything, write nothing. */
    dryRun?: boolean;
    /** Only these channel ids. */
    channels?: string[];
    /** Read at most this many pages of 50 uploads per channel (for tests). */
    pages?: number;
    /** Dry runs only: decide uploads as if never seen (to compare with earlier decisions). */
    ignoreKnown?: boolean;
    /** Upload alerts: only the newest uploads; uploads already in review are left for the daily run. */
    fresh?: boolean;
    trigger?: ImportRun["trigger"];
  } = {},
): Promise<ImportRun & { decisions?: ImportItem[] }> {
  const mode = hasYoutubeKey() ? "api" : "feed";
  const before = await readImports();
  const settings = await readSettings();
  if (opts.dryRun && opts.ignoreKnown) {
    before.items = {};
    before.fullyImported = IMPORT_CHANNELS.map((c) => c.id);
  }
  const store = await getStore();
  // auto-published shows: the last episode already on Yunhai, to catch numbering surprises
  const lastEpisode = new Map<number, number>();
  const autoIds = [...new Set(Object.values(settings.autoPublish))];
  if (autoIds.length) {
    const { data } = await adminDb()
      .from("episode_sources")
      .select("media_id,episode")
      .in("media_id", autoIds);
    for (const r of (data ?? []) as { media_id: number; episode: number }[])
      lastEpisode.set(
        r.media_id,
        Math.max(lastEpisode.get(r.media_id) ?? 0, r.episode),
      );
  }
  const cache = new Map<string, Promise<Candidate[]>>();
  const run: ImportRun = {
    at: new Date().toISOString(),
    mode,
    seen: 0,
    added: 0,
    pending: 0,
    waiting: 0,
    errors: [],
    channels: [],
    trigger: opts.trigger,
  };
  const decisions: ImportItem[] = [];
  const freshlyAdded: NewEpisode[] = [];
  const nowIso = () => new Date().toISOString();
  const fullDone: string[] = [];
  const channels = IMPORT_CHANNELS.filter(
    (c) => !opts.channels || opts.channels.includes(c.id),
  );

  for (const ch of channels) {
    const cr: ChannelRun = {
      id: ch.id,
      seen: 0,
      added: 0,
      pending: 0,
      waiting: 0,
      skipped: 0,
    };
    run.channels!.push(cr);
    const fail = (e: unknown) => {
      const msg = e instanceof Error ? e.message : String(e);
      cr.error = msg;
      run.errors.push(msg.startsWith(ch.name) ? msg : `${ch.name}: ${msg}`);
    };
    let uploads: Upload[];
    try {
      const full =
        mode === "api" && !opts.pages && !before.fullyImported.includes(ch.id);
      uploads =
        mode === "api"
          ? await fromApi(ch, before.items, full, opts.pages)
          : await fromFeed(ch);
      if (full) fullDone.push(ch.id);
    } catch (e) {
      fail(e);
      continue;
    }
    // items still pending or waiting from earlier runs get another look, even if no longer in the newest uploads
    const fetched = new Set(uploads.map((u) => u.videoId));
    if (!opts.fresh)
    for (const it of Object.values(before.items))
      if (
        it.channelId === ch.id &&
        (it.status === "pending" || it.status === "waiting") &&
        !fetched.has(it.videoId)
      )
        uploads.push({
          videoId: it.videoId,
          title: it.title,
          publishedAt: it.publishedAt,
        });

    // read titles first: only uploads that look like episodes need YouTube's details (1 quota unit per 50)
    const todo = uploads
      .filter((u) =>
        opts.fresh
          ? !before.items[u.videoId] ||
            before.items[u.videoId].status === "waiting"
          : needsLook(before.items[u.videoId], Boolean(opts.recheckReview)),
      )
      .map((u) => ({ u, p: parseTitleFor(u.title, ch.parser) }));
    let details: Map<string, VideoInfo> | null = null;
    if (mode === "api") {
      try {
        details = await videoDetails(
          todo.filter((x) => x.p.kind === "episode").map((x) => x.u.videoId),
        );
      } catch (e) {
        fail(e);
        continue;
      }
    }
    const updates: ImportItem[] = [];

    const decide = async ({ u, p }: (typeof todo)[number]): Promise<void> => {
      run.seen++;
      cr.seen++;
      const info = details ? (details.get(u.videoId) ?? null) : undefined;
      const base = {
        videoId: u.videoId,
        channelId: ch.id,
        title: info?.title ?? u.title,
        publishedAt: u.publishedAt,
        updatedAt: nowIso(),
      };
      const skip = (reason: string) => {
        updates.push({ ...base, status: "skipped", reason });
        cr.skipped++;
      };
      if (p.kind === "skip") return skip(p.reason);
      const item: ImportItem = {
        ...base,
        status: "pending",
        name: p.name,
        episode: p.episode,
        language: p.language ?? ch.language,
      };
      const review = (reason: string, extra: Partial<ImportItem> = {}) => {
        updates.push({ ...item, ...extra, status: "pending", reason });
        run.pending++;
        cr.pending++;
      };
      const wait = (reason: string, extra: Partial<ImportItem> = {}) => {
        updates.push({ ...item, ...extra, status: "waiting", reason });
        run.waiting++;
        cr.waiting++;
      };

      // ── is it playable, and is it one whole episode? ──
      const minutes = info?.durationSec != null ? info.durationSec / 60 : null;
      if (details) {
        if (info && info.channelId !== ch.id)
          return skip(`Uploaded by another channel (${info.channelTitle})`);
        const ok = playability(info ?? undefined);
        if (!ok.ok && ok.action === "wait") return wait(ok.reason);
        if (minutes != null && minutes < (ch.length?.min ?? EPISODE_LENGTH.min))
          return skip(
            `Only ${minutes.toFixed(1)} min: too short for a full episode`,
          );
        if (!ok.ok) return review(ok.reason);
      } else if (ch.parser !== "default") {
        return review(
          "No YouTube API key, so length and availability can't be checked. Check the video, then approve.",
        );
      }
      const regions = info ? regionNote(info) : null;
      const notes = [regions, info?.madeForKids ? "Made for kids" : null]
        .filter(Boolean)
        .join(" · ");
      const withNotes = (r: string) => (notes ? `${r} (${notes})` : r);

      // ── which show and episode? ──
      // the admin may have told us which show this name is (or that it's not one we list)
      const learned = before.names[normName(p.name)];
      if (learned === null)
        return skip(`You chose not to import 《${p.name}》`);
      let mediaId: number;
      let siteEpisode: number;
      let show: Candidate | null = null;
      if (typeof learned === "number") {
        mediaId = learned;
        siteEpisode = p.episode;
        if (ch.parser !== "default") {
          // new channels: the numbering learned from the admin's approval for this channel and name
          const shift = settings.episodeShift[shiftKey(ch.id, p.name)];
          if (shift != null) siteEpisode = p.episode + shift;
          else if (ch.parser === "iqiyi" && /年番/.test(p.name))
            return review(
              withNotes(
                `iQIYI numbers 年番 shows straight on from earlier seasons. Approve one episode with the right number and “Always use this show” ticked: the difference is remembered for this channel.`,
              ),
              { mediaId, episode: siteEpisode },
            );
        }
      } else {
        let match: Match | null;
        try {
          match = await matchShow(p, ch, minutes, cache);
        } catch (e) {
          if (e instanceof AniListUnavailable) return wait(e.message);
          throw e;
        }
        if (!match)
          return review(
            `AniList has no show named ${/\p{Script=Han}/u.test(p.name) ? `《${p.name}》` : `“${p.name}”`}${p.english && p.english !== p.name ? ` or “${p.english}”` : ""}, so Yunhai has no page for it yet. If it's listed under another name, enter that show's id; otherwise reject.`,
          );
        show = match.show;
        mediaId = show.id;
        item.showTitle = showTitleOf(show);
        // site numbering = AniList numbering + the show's offset
        siteEpisode = match.episode + (store.shows[show.id]?.offset ?? 0);
        const maxEpisode = show.nextAiringEpisode
          ? show.nextAiringEpisode.episode - 1
          : show.episodes;
        const problem =
          match.unsure ??
          numberingDoubt(ch, p, match, item.showTitle) ??
          (maxEpisode == null
            ? "AniList doesn't say how many episodes have aired. Check the number, then approve."
            : match.episode < 1 || match.episode > maxEpisode
              ? `That's episode ${match.episode} of ${item.showTitle}, but AniList lists ${maxEpisode}. If the channel numbers straight on from an earlier season, subtract that season's episodes. Check the number, then approve.`
              : null);
        if (problem)
          return review(withNotes(problem), { mediaId, episode: siteEpisode });
      }
      item.mediaId = mediaId;
      item.episode = siteEpisode;
      if (info?.durationSec != null) {
        const bad = lengthProblem(info.durationSec, ch, mediaId, show);
        if (bad)
          return review(withNotes(bad), { mediaId, episode: siteEpisode });
      }
      const autoKey = shiftKey(ch.id, p.name);
      const auto =
        ch.reviewOnly &&
        typeof learned === "number" &&
        settings.autoPublish[autoKey] === mediaId;
      if (auto) {
        // only the next few episodes after the last one on Yunhai: anything else is a numbering surprise
        const last = lastEpisode.get(mediaId) ?? 0;
        if (siteEpisode < 1 || siteEpisode > last + 3)
          return review(
            withNotes(
              `Auto-publish held this back: it works out to episode ${siteEpisode}, but the last episode on Yunhai is ${last}. Check the number, then approve.`,
            ),
            { mediaId, episode: siteEpisode },
          );
      }
      if (ch.reviewOnly && !auto)
        return review(
          withNotes(
            `Review-only channel: would add as ${item.showTitle ?? `#${mediaId}`} episode ${siteEpisode}.`,
          ),
          { mediaId, episode: siteEpisode },
        );
      if (opts.dryRun) {
        updates.push({
          ...item,
          status: "added",
          reason: "Dry run: would be added",
        });
        run.added++;
        cr.added++;
        return;
      }

      const saved = await saveImported(item, mediaId, siteEpisode, info);
      if (saved === "added")
        freshlyAdded.push({ mediaId, episode: siteEpisode, publishedAt: item.publishedAt });
      if (saved === "added")
        lastEpisode.set(
          mediaId,
          Math.max(lastEpisode.get(mediaId) ?? 0, siteEpisode),
        );
      if (saved === "added" || saved === "duplicate") {
        updates.push({
          ...item,
          status: "added",
          reason:
            saved === "duplicate" ? "Was already a server" : notes || undefined,
        });
        if (saved === "added") {
          run.added++;
          cr.added++;
        }
      } else wait(saved.error); // e.g. members-only or not embeddable yet: try again next run
    };
    // a few at a time: AniList lookups and embed checks in parallel
    await mapLimit(todo, 6, decide);
    if (opts.dryRun) {
      decisions.push(...updates);
      continue;
    }
    // save after each channel, so a long first import keeps its progress
    await updateImports((s: ImportState) => {
      for (const u of updates) s.items[u.videoId] = u;
      if (fullDone.includes(ch.id))
        s.fullyImported = [...new Set([...s.fullyImported, ch.id])];
    });
  }

  if (opts.dryRun) return { ...run, decisions };
  // "Notify me" followers: one notification per show for episodes uploaded in the last few days
  try {
    const sent = await notifyNewEpisodes(freshlyAdded);
    if (sent) run.notified = sent;
  } catch (e) {
    run.errors.push(`Notifications: ${e instanceof Error ? e.message : String(e)}`);
  }
  // dual write (data model step 3): new videos point at their episode in the shows model too
  const model = await linkEpisodes();
  if (model.error) run.errors.push(`Shows model: ${model.error}`);
  await updateImports((s: ImportState) => {
    run.titlesCleared = clearOldTitles(s);
    s.fullyImported = [...new Set([...s.fullyImported, ...fullDone])];
    // upload alerts also fire for title edits: only keep the ones that found something
    if (opts.trigger !== "instant" || run.seen > 0) s.runs.push(run);
  });
  return run;
}
