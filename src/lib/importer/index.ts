import "server-only";
import { gql } from "../anilist";
import { mapLimit } from "../admin-data";
import { getStore } from "../store";
import { adminDb } from "../sources";
import { youtube } from "../providers/youtube";
import { IMPORT_CHANNELS, type ImportChannel } from "./channels";
import { baseName, normName, parseTitle } from "./parse";
import {
  readImports,
  updateImports,
  type ImportItem,
  type ImportRun,
  type ImportState,
} from "./state";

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
): Promise<Upload[]> {
  const key = process.env.YOUTUBE_API_KEY!;
  const playlist = `UU${ch.id.slice(2)}`; // every channel's "uploads" playlist
  const out: Upload[] = [];
  let pageToken = "";
  for (let page = 0; page < (full ? 500 : 4); page++) {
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
        const search = (s: string) =>
          gql<{ Page: { media: Candidate[] } }>(
            `query ($s: String) { Page(perPage: 25) { media(search: $s, type: ANIME, countryOfOrigin: "CN") {
          id status episodes title { native romaji english } synonyms nextAiringEpisode { episode } startDate { year } } } }`,
            { s },
          )
            .then((d) => d.Page.media)
            .catch(() => [] as Candidate[]);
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

/** Save a server for an episode. "duplicate" when that video is already a server there. */
export async function saveImported(
  item: Pick<ImportItem, "videoId" | "channelId" | "language">,
  mediaId: number,
  episode: number,
): Promise<"added" | "duplicate" | { error: string }> {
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
      is_default: false,
      title: res.source.title?.slice(0, 300) ?? null,
      uploader: res.source.uploader?.slice(0, 200) ?? null,
      uploader_url: res.source.uploaderUrl?.slice(0, 500) ?? null,
      thumbnail: res.source.thumbnail,
    });
  if (error?.code === "23505") return "duplicate";
  if (error) return { error: error.message };
  return "added";
}

/** One import pass over every channel. Returns what happened. */
export async function runImport(
  opts: { recheckReview?: boolean } = {},
): Promise<ImportRun> {
  const mode = hasYoutubeKey() ? "api" : "feed";
  const before = await readImports();
  const [store] = await Promise.all([getStore()]);
  const cache = new Map<string, Promise<Candidate[]>>();
  const run: ImportRun = {
    at: new Date().toISOString(),
    mode,
    seen: 0,
    added: 0,
    pending: 0,
    waiting: 0,
    errors: [],
  };
  const updates: ImportItem[] = [];
  const nowIso = () => new Date().toISOString();
  const fullDone: string[] = [];

  for (const ch of IMPORT_CHANNELS) {
    let uploads: Upload[];
    try {
      const full = mode === "api" && !before.fullyImported.includes(ch.id);
      uploads =
        mode === "api"
          ? await fromApi(ch, before.items, full)
          : await fromFeed(ch);
      if (full) fullDone.push(ch.id);
    } catch (e) {
      run.errors.push(e instanceof Error ? e.message : String(e));
      continue;
    }
    // items still pending or waiting from earlier runs get another look, even if no longer in the newest uploads
    const fetched = new Set(uploads.map((u) => u.videoId));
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
    const decide = async (u: Upload): Promise<void> => {
      const prev = before.items[u.videoId];
      // added, skipped or rejected: decided. Waiting ones are retried every run (they may have gone public);
      // ones in review are re-matched about once a week (AniList may have added the show), or when asked.
      if (prev && !["waiting", "pending"].includes(prev.status)) return;
      if (
        prev?.status === "pending" &&
        !opts.recheckReview &&
        Date.now() - Date.parse(prev.updatedAt) < 7 * 86400_000
      )
        return;
      run.seen++;
      const base = {
        videoId: u.videoId,
        channelId: ch.id,
        title: u.title,
        publishedAt: u.publishedAt,
        updatedAt: nowIso(),
      };
      const p = parseTitle(u.title);
      if (p.kind === "skip") {
        updates.push({ ...base, status: "skipped", reason: p.reason });
        return;
      }
      const item: ImportItem = {
        ...base,
        status: "pending",
        name: p.name,
        episode: p.episode,
        language: p.language,
      };

      // the admin may have told us which show this name is (or that it's not one we list)
      const learned = before.names[normName(p.name)];
      if (learned === null) {
        updates.push({
          ...item,
          status: "skipped",
          reason: `You chose not to import 《${p.name}》`,
        });
        return;
      }
      let mediaId: number;
      let siteEpisode: number;
      if (typeof learned === "number") {
        mediaId = learned;
        siteEpisode = p.episode;
      } else {
        const match = await findShow(p.name, p.english, p.episode, cache);
        if (!match) {
          updates.push({
            ...item,
            reason: `AniList has no show named 《${p.name}》${p.english ? ` or “${p.english}”` : ""}, so Yunhai has no page for it yet. If it's listed under another name, enter that show's id; otherwise reject.`,
          });
          run.pending++;
          return;
        }
        const show = match.show;
        mediaId = show.id;
        item.showTitle = showTitleOf(show);
        // site numbering = AniList numbering + the show's offset
        siteEpisode = match.episode + (store.shows[show.id]?.offset ?? 0);
        const maxEpisode = show.nextAiringEpisode
          ? show.nextAiringEpisode.episode - 1
          : show.episodes;
        const problem =
          match.unsure ??
          (maxEpisode == null
            ? "AniList doesn't say how many episodes have aired. Check the number, then approve."
            : match.episode < 1 || match.episode > maxEpisode
              ? `That's episode ${match.episode} of ${item.showTitle}, but AniList lists ${maxEpisode}. Check the number, then approve.`
              : null);
        if (problem) {
          updates.push({
            ...item,
            mediaId,
            episode: siteEpisode,
            reason: problem,
          });
          run.pending++;
          return;
        }
      }
      item.mediaId = mediaId;
      item.episode = siteEpisode;

      const saved = await saveImported(item, mediaId, siteEpisode);
      if (saved === "added" || saved === "duplicate") {
        updates.push({
          ...item,
          status: "added",
          reason: saved === "duplicate" ? "Was already a server" : undefined,
        });
        if (saved === "added") run.added++;
      } else {
        // members-only or not embeddable yet: try again next run
        updates.push({ ...item, status: "waiting", reason: saved.error });
        run.waiting++;
      }
    };
    // a few at a time: YouTube embed checks and AniList lookups in parallel
    await mapLimit(uploads, 6, decide);
    // save after each channel, so a long first import keeps its progress
    const done = updates.splice(0);
    await updateImports((s: ImportState) => {
      for (const u of done) s.items[u.videoId] = u;
      if (fullDone.includes(ch.id))
        s.fullyImported = [...new Set([...s.fullyImported, ch.id])];
    });
  }

  await updateImports((s: ImportState) => {
    for (const u of updates) s.items[u.videoId] = u;
    s.fullyImported = [...new Set([...s.fullyImported, ...fullDone])];
    s.runs.push(run);
  });
  return run;
}
