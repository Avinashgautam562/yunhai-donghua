import "server-only";
import {
  BROWSE_PAGE_SIZE,
  BROWSE_STATUSES,
  browseMedia,
  searchMedia,
  type BrowseFilter,
  type BrowseStatus,
  type Media,
} from "./anilist";
import { getCatalogue, matchCatalogue } from "./catalogue";
import { spacedPinyin } from "./pinyin";
import { getSourceIndex } from "./sources";
import { searchEntries } from "./model/catalogue";
import { pagePaths } from "./model/paths";
import { showHref } from "./links";

export type SearchResult = {
  results: Media[];
  /** Exact count when known without extra requests (searches, playable filter); else null (see countMedia). */
  total: number | null;
  hasNextPage: boolean;
  /** AniList couldn't be reached: only shows on Yunhai could be searched (maybe none). */
  failed: boolean;
};

export type BrowseQuery = BrowseFilter & { page: number; playable: boolean };

const STATUS_OF: Record<BrowseStatus, string> = BROWSE_STATUSES;

/**
 * Shows on Yunhai only, one card per show (seasons merged), filtered, sorted and paged here: no AniList request
 * beyond the cached catalogue, which only adds genres and scores. Without it, the shows still list from the database.
 */
async function browsePlayable(f: BrowseQuery): Promise<SearchResult> {
  const { entries } = await searchEntries(true);
  if (!entries.length) return { results: [], total: 0, hasNextPage: false, failed: true };
  let list: Media[] = f.q ? matchCatalogue(entries, f.q) : [...entries];
  if (f.genre) list = list.filter((m) => m.genres.includes(f.genre));
  if (f.status) list = list.filter((m) => m.status === STATUS_OF[f.status as BrowseStatus]);
  const sort = f.sort || (f.q ? "" : "popular");
  if (sort === "popular") list.sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0));
  if (sort === "score") list.sort((a, b) => (b.averageScore ?? 0) - (a.averageScore ?? 0));
  if (sort === "newest")
    list.sort((a, b) => (b.seasonYear ?? 0) - (a.seasonYear ?? 0) || b.id - a.id);
  const start = (f.page - 1) * BROWSE_PAGE_SIZE;
  return {
    results: list.slice(start, start + BROWSE_PAGE_SIZE),
    total: list.length,
    hasNextPage: start + BROWSE_PAGE_SIZE < list.length,
    failed: false,
  };
}

/** Matches among shows on Yunhai (one entry per show), and every page id those matches stand for. */
async function localMatches(q: string, withAniList: boolean) {
  const { entries, covered } = await searchEntries(withAniList).catch((e) => {
    console.error("[search] catalogue:", e);
    return { entries: [] as Awaited<ReturnType<typeof getCatalogue>>, covered: new Map<number, number[]>() };
  });
  const matches = matchCatalogue(entries, q);
  const shown = new Set(matches.flatMap((m) => covered.get(m.id) ?? [m.id]));
  return { matches, shown, failed: !entries.length };
}

/**
 * Browse and search. Searching puts shows on Yunhai that match (also by joined pinyin or initials) ahead of AniList's
 * results on the first page, one card per show; AniList's results skip the seasons of those shows. If AniList finds
 * nothing for joined pinyin ("xianni"), it asks again with spaced syllables.
 */
export async function searchDonghua(f: BrowseQuery): Promise<SearchResult> {
  if (f.playable) return browsePlayable(f);
  const filter = { q: f.q, genre: f.genre, status: f.status, sort: f.sort };
  if (!f.q || f.page > 1) {
    try {
      const r = await browseMedia({ ...filter, page: f.page });
      return { results: r.media, total: r.total, hasNextPage: r.hasNextPage, failed: false };
    } catch (e) {
      console.error("[search]", e);
      return { results: [], total: null, hasNextPage: false, failed: true };
    }
  }
  const [remote, found] = await Promise.all([
    browseMedia({ ...filter, page: 1 }).catch((e) => {
      console.error("[search]", e);
      return null;
    }),
    localMatches(f.q, true),
  ]);
  let anilist = remote;
  const spaced = spacedPinyin(f.q);
  if (anilist && anilist.media.length === 0 && spaced)
    anilist = await browseMedia({ ...filter, q: spaced, page: 1 }).catch(() => null);
  let local: Media[] = found.matches;
  if (f.genre) local = local.filter((m) => m.genres.includes(f.genre));
  if (f.status) local = local.filter((m) => m.status === STATUS_OF[f.status as BrowseStatus]);
  const seen = new Set<number>();
  const others = (anilist?.media ?? []).filter((m) => !found.shown.has(m.id));
  const results = [...local, ...others].filter((m) => !seen.has(m.id) && seen.add(m.id));
  const extra = results.length - (anilist?.media.length ?? 0);
  return {
    results,
    total: anilist?.total != null ? anilist.total + extra : anilist ? null : results.length,
    hasNextPage: anilist?.hasNextPage ?? false,
    failed: anilist === null,
  };
}

export type Suggestion = {
  id: number;
  /** The show's page: /donghua/<slug>, or /anime/<id> outside the shows model. */
  href: string;
  title: string;
  sub: string;
  cover: string | null;
  onYunhai: boolean;
};

/** Up to 7 quick suggestions while typing: shows on Yunhai first, AniList only to fill a short list. */
export async function suggest(q: string): Promise<{ results: Suggestion[]; partial: boolean }> {
  const found = await localMatches(q, false);
  let partial = found.failed;
  let list: Media[] = found.matches.slice(0, 7);
  // AniList only fills a short list: a matched show counts once per season it stands for (Perfect World is 7),
  // as when each season was its own result. Two Chinese characters are already a full name (仙逆), two letters aren't.
  const short = list.length < 4 && found.shown.size < 4;
  if (short && (q.length >= 3 || /\p{Script=Han}/u.test(q))) {
    let more = await searchMedia(q, "").catch(() => {
      partial = true;
      return [] as Media[];
    });
    const spaced = spacedPinyin(q);
    if (!more.length && spaced) more = await searchMedia(spaced, "").catch(() => [] as Media[]);
    const seen = new Set([...list.map((m) => m.id), ...found.shown]);
    list = [...list, ...more.filter((m) => !seen.has(m.id))].slice(0, 7);
  }
  const index = await getSourceIndex().catch(() => ({}) as Record<number, unknown>);
  const paths = await pagePaths(list.map((m) => m.id));
  const results = list.map((m) => ({
    id: m.id,
    href: showHref(m.id, paths),
    title: m.title.english || m.title.romaji || m.title.native || "Untitled",
    sub: [m.title.native, m.seasonYear, m.format?.replace("_", " ")].filter(Boolean).join(" · "),
    cover: m.coverImage.large,
    onYunhai: m.id in index,
  }));
  return { results, partial };
}
