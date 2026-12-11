import { cacheLife } from "next/cache";
import { stored, storedBatch } from "./anilist-store";

const ENDPOINT = "https://graphql.anilist.co";
/** Ids above this are Yunhai's own show pages (see local-shows.ts); same value as LOCAL_BASE there. */
const LOCAL_BASE = 9_000_000;

export type Media = {
  id: number;
  title: {
    romaji: string | null;
    english: string | null;
    native: string | null;
  };
  coverImage: {
    extraLarge: string | null;
    large: string | null;
    color: string | null;
  };
  bannerImage: string | null;
  genres: string[];
  averageScore: number | null;
  popularity: number | null;
  episodes: number | null;
  status: string | null;
  format: string | null;
  season: string | null;
  seasonYear: number | null;
  studios: { nodes: { name: string }[] };
  nextAiringEpisode: { episode: number; airingAt: number } | null;
  description: string | null;
};

export type AiringItem = { episode: number; airingAt: number; media: Media };

export type MediaDetail = Media & {
  /** AniList country of origin (CN, TW, JP…); not set on Yunhai's own pages. */
  countryOfOrigin?: string | null;
  startDate: { year: number | null; month: number | null; day: number | null };
  duration: number | null;
  source: string | null;
  trailer: { id: string; site: string } | null;
  externalLinks: {
    url: string;
    site: string;
    type: string;
    language: string | null;
    color: string | null;
  }[];
  characters: {
    edges: {
      role: string;
      node: {
        id: number;
        name: { full: string; native: string | null };
        image: { large: string | null };
      };
    }[];
  };
  recommendations: {
    nodes: { mediaRecommendation: (Media & { countryOfOrigin?: string | null }) | null }[];
  };
};

const MEDIA_FIELDS = `
  id
  title { romaji english native }
  coverImage { extraLarge large color }
  bannerImage
  genres
  averageScore
  popularity
  episodes
  status
  format
  season
  seasonYear
  studios(isMain: true) { nodes { name } }
  nextAiringEpisode { episode airingAt }
  description(asHtml: false)
`;

export async function gql<T>(
  query: string,
  variables: Record<string, unknown> = {},
): Promise<T> {
  for (let attempt = 0; attempt < 3; attempt++) {
    let res: Response;
    try {
      res = await fetch(ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          // AniList refuses requests without one (403)
          "User-Agent": "Yunhai/1.0 (+https://yunhai-donghua.vercel.app)",
        },
        body: JSON.stringify({ query, variables }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch (e) {
      // network error or timeout: try again, then give up
      if (attempt === 2) throw e;
      await new Promise((r) => setTimeout(r, 500));
      continue;
    }
    if (res.status === 429 || res.status >= 500) {
      const wait = Number(res.headers.get("Retry-After") ?? "2");
      await new Promise((r) => setTimeout(r, Math.min(wait, 10) * 1000));
      continue;
    }
    const json = await res.json();
    if (!res.ok || json.errors) {
      throw new Error(
        `AniList error ${res.status}: ${JSON.stringify(json.errors ?? json)}`,
      );
    }
    return json.data as T;
  }
  throw new Error("AniList is busy or down: gave up after retries");
}

/** Everything the homepage needs, refreshed hourly. */
export async function getHomeData() {
  "use cache";
  cacheLife("hours");
  return stored("home", () => fetchHomeData());
}

async function fetchHomeData() {

  const base = `type: ANIME, countryOfOrigin: "CN", isAdult: false`;
  const lists = await gql<{
    trending: { media: Media[] };
    topRated: { media: Media[] };
    allTime: { media: Media[] };
    fresh: { media: Media[] };
  }>(`{
    trending: Page(perPage: 12) { media(${base}, sort: TRENDING_DESC) { ${MEDIA_FIELDS} } }
    topRated: Page(perPage: 10) { media(${base}, sort: SCORE_DESC, popularity_greater: 3000) { ${MEDIA_FIELDS} } }
    allTime: Page(perPage: 10) { media(${base}, sort: POPULARITY_DESC) { ${MEDIA_FIELDS} } }
    fresh: Page(perPage: 6) { media(${base}, status: RELEASING, sort: START_DATE_DESC) { ${MEDIA_FIELDS} } }
  }`);

  // Every airing donghua, not just one page of 50 (AniList's per-page cap), so none drop off quietly.
  type Releasing = Pick<
    Media,
    "id" | "title" | "coverImage" | "nextAiringEpisode" | "episodes"
  >;
  const releasing: Releasing[] = [];
  for (let page = 1; page <= 4; page++) {
    const data = await gql<{
      Page: { pageInfo: { hasNextPage: boolean }; media: Releasing[] };
    }>(
      `query ($page: Int) {
        Page(page: $page, perPage: 50) {
          pageInfo { hasNextPage }
          media(${base}, status: RELEASING, sort: POPULARITY_DESC) {
            id episodes title { romaji english native } coverImage { large extraLarge color } nextAiringEpisode { episode airingAt }
          }
        }
      }`,
      { page },
    );
    releasing.push(...data.Page.media);
    if (!data.Page.pageInfo.hasNextPage) break;
  }

  const now = Math.floor(Date.now() / 1000);
  const ids = releasing.map((m) => m.id);
  const airing: AiringItem[] = [];
  for (let page = 1; page <= 6; page++) {
    const data = await gql<{
      Page: {
        pageInfo: { hasNextPage: boolean };
        airingSchedules: AiringItem[];
      };
    }>(
      `query ($ids: [Int], $from: Int, $to: Int, $page: Int) {
        Page(page: $page, perPage: 50) {
          pageInfo { hasNextPage }
          airingSchedules(mediaId_in: $ids, airingAt_greater: $from, airingAt_lesser: $to, sort: TIME) {
            episode airingAt media { ${MEDIA_FIELDS} }
          }
        }
      }`,
      { ids, from: now - 10 * 86400, to: now + 9 * 86400, page },
    );
    airing.push(...data.Page.airingSchedules);
    if (!data.Page.pageInfo.hasNextPage) break;
  }

  const hero = lists.trending.media.filter((m) => m.bannerImage).slice(0, 6);

  return {
    fetchedAt: now,
    hero,
    schedule: airing,
    trending: lists.trending.media.slice(0, 10),
    topRated: lists.topRated.media,
    allTime: lists.allTime.media,
    fresh: lists.fresh.media,
    releasing,
  };
}

export async function getMedia(id: number) {
  "use cache";
  cacheLife("hours");
  if (id > LOCAL_BASE) {
    // Yunhai's own page for a show AniList doesn't list
    const { getLocalShow, toDetail } = await import("./local-shows");
    const local = await getLocalShow(id);
    return local ? toDetail(local) : null;
  }

  return stored(`media:${id}`, () => fetchMedia(id));
}

async function fetchMedia(id: number) {
  const data = await gql<{
    Media: MediaDetail | null;
    aired: { airingSchedules: { episode: number; airingAt: number }[] };
  }>(
    `query ($id: Int) {
      aired: Page(perPage: 50) {
        airingSchedules(mediaId: $id, notYetAired: false, sort: EPISODE_DESC) { episode airingAt }
      }
      Media(id: $id, type: ANIME) {
        ${MEDIA_FIELDS}
        countryOfOrigin
        startDate { year month day }
        duration
        source
        trailer { id site }
        externalLinks { url site type language color }
        characters(sort: [ROLE, FAVOURITES_DESC], perPage: 8) {
          edges { role node { id name { full native } image { large } } }
        }
        recommendations(sort: RATING_DESC, perPage: 12) {
          nodes { mediaRecommendation { ${MEDIA_FIELDS} countryOfOrigin } }
        }
      }
    }`,
    { id },
  );
  if (!data.Media) return null;
  return { ...data.Media, recentEpisodes: data.aired.airingSchedules };
}

/** Air times over the last 70 days for a few shows (one or two requests). For upload-delay estimates. */
export async function getAiredHistory(
  ids: number[],
): Promise<{ mediaId: number; episode: number; airingAt: number }[]> {
  "use cache";
  cacheLife("hours");
  const list = [...new Set(ids)].filter((id) => id <= LOCAL_BASE).sort((a, b) => a - b);
  if (!list.length) return [];
  const now = Math.floor(Date.now() / 1000);
  const out: { mediaId: number; episode: number; airingAt: number }[] = [];
  for (let page = 1; page <= 4; page++) {
    const data = await gql<{
      Page: {
        pageInfo: { hasNextPage: boolean };
        airingSchedules: { mediaId: number; episode: number; airingAt: number }[];
      };
    }>(
      `query ($ids: [Int], $from: Int, $to: Int, $page: Int) {
        Page(page: $page, perPage: 50) {
          pageInfo { hasNextPage }
          airingSchedules(mediaId_in: $ids, airingAt_greater: $from, airingAt_lesser: $to, sort: TIME) {
            mediaId episode airingAt
          }
        }
      }`,
      { ids: list, from: now - 70 * 86400, to: now, page },
    );
    out.push(...data.Page.airingSchedules);
    if (!data.Page.pageInfo.hasNextPage) break;
  }
  return out;
}

/** Quick search, first page only (suggestions and the plain search). */
export async function searchMedia(q: string, genre: string) {
  return (await browseMedia({ q, genre, status: "", sort: "", page: 1 })).media;
}

export const BROWSE_SORTS = {
  popular: "POPULARITY_DESC",
  score: "SCORE_DESC",
  newest: "START_DATE_DESC",
} as const;
export type BrowseSort = keyof typeof BROWSE_SORTS;

export const BROWSE_STATUSES = {
  airing: "RELEASING",
  finished: "FINISHED",
  upcoming: "NOT_YET_RELEASED",
  hiatus: "HIATUS",
} as const;
export type BrowseStatus = keyof typeof BROWSE_STATUSES;

export type BrowseFilter = {
  q: string;
  genre: string;
  status: BrowseStatus | "";
  /** Empty: best match when searching, else most popular. */
  sort: BrowseSort | "";
};

export const BROWSE_PAGE_SIZE = 36;
/** AniList reports this when there are more results than it will count. */
const TOTAL_CAP = 5000;

const browseArgs = (f: BrowseFilter) => ({
  q: f.q || undefined,
  genre: f.genre || undefined,
  status: f.status ? BROWSE_STATUSES[f.status] : undefined,
});
const BROWSE_VARS = "$q: String, $genre: String, $status: MediaStatus";
const BROWSE_WHERE = `type: ANIME, countryOfOrigin: "CN", isAdult: false, search: $q, genre: $genre, status: $status`;

/** One page of Chinese animation for Browse. Cached per filter and page, so AniList sees it once an hour at most. */
export async function browseMedia(
  f: BrowseFilter & { page: number },
): Promise<{ media: Media[]; hasNextPage: boolean; total: number | null }> {
  "use cache";
  cacheLife("hours");
  const sort = f.sort ? BROWSE_SORTS[f.sort] : f.q ? "SEARCH_MATCH" : "POPULARITY_DESC";
  const data = await gql<{
    Page: { pageInfo: { total: number; hasNextPage: boolean }; media: Media[] };
  }>(
    `query (${BROWSE_VARS}, $page: Int) {
      Page(page: $page, perPage: ${BROWSE_PAGE_SIZE}) {
        pageInfo { total hasNextPage }
        media(${BROWSE_WHERE}, sort: [${sort}, ID_DESC]) { ${MEDIA_FIELDS} }
      }
    }`,
    { ...browseArgs(f), page: f.page },
  );
  const { total, hasNextPage } = data.Page.pageInfo;
  return {
    media: data.Page.media,
    hasNextPage,
    // the reported total is only real below AniList's cap
    total: total < TOTAL_CAP ? total : null,
  };
}

/**
 * How many titles match a Browse filter. AniList reports at most 5,000, so above that the last page is found by
 * halving (about 7 tiny requests), cached for a day per filter.
 */
export async function countMedia(f: BrowseFilter): Promise<number> {
  "use cache";
  cacheLife("days");
  const page = async (n: number) =>
    (
      await gql<{ Page: { pageInfo: { total: number }; media: { id: number }[] } }>(
        `query (${BROWSE_VARS}, $page: Int) {
          Page(page: $page, perPage: 50) {
            pageInfo { total }
            media(${BROWSE_WHERE}) { id }
          }
        }`,
        { ...browseArgs({ ...f, sort: "" }), page: n },
      )
    ).Page;
  const first = await page(1);
  if (first.pageInfo.total < TOTAL_CAP) return first.pageInfo.total;
  // find the last non-empty page of 50 (AniList serves at most 100 such pages)
  let lo = 1;
  let hi = 100;
  let lastLen = first.media.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const p = await page(mid);
    if (p.media.length) {
      lo = mid;
      lastLen = p.media.length;
    } else hi = mid - 1;
  }
  return (lo - 1) * 50 + lastLen;
}

export const GENRES = [
  "Action",
  "Adventure",
  "Comedy",
  "Drama",
  "Fantasy",
  "Mystery",
  "Romance",
  "Sci-Fi",
  "Slice of Life",
  "Supernatural",
  "Mahou Shoujo",
  "Psychological",
];

/** Full media objects for a list of ids, any length (AniList returns at most 50 per request). */
export async function getMediaBatch(ids: number[]): Promise<Media[]> {
  "use cache";
  cacheLife("hours");
  const all = [...new Set(ids)];
  const unique = all.filter((id) => id <= LOCAL_BASE);
  const localIds = all.filter((id) => id > LOCAL_BASE);
  let local: Media[] = [];
  if (localIds.length) {
    const { getLocalShows, toMedia } = await import("./local-shows");
    local = (await getLocalShows())
      .filter((s) => localIds.includes(s.id) && !s.movedTo)
      .map(toMedia);
  }
  const remote = unique.length ? await storedBatch(unique, fetchMediaBatch) : [];
  return [...remote, ...local];
}

async function fetchMediaBatch(ids: number[]): Promise<Media[]> {
  const chunks: number[][] = [];
  for (let i = 0; i < ids.length; i += 50) chunks.push(ids.slice(i, i + 50));
  const pages = await Promise.all(
    chunks.map((c) =>
      gql<{ Page: { media: Media[] } }>(
        `query ($ids: [Int]) { Page(perPage: 50) { media(id_in: $ids, type: ANIME) { ${MEDIA_FIELDS} } } }`,
        { ids: c },
      ),
    ),
  );
  return pages.flatMap((p) => p.Page.media);
}

export type AvatarChoice = {
  id: number;
  name: string;
  native: string | null;
  image: string;
};
export type AvatarGroup = {
  mediaId: number;
  show: string;
  characters: AvatarChoice[];
};

/** Profile avatars: the most-loved characters of the most popular donghua. Refreshed daily. */
export async function getAvatarCatalog(): Promise<AvatarGroup[]> {
  "use cache";
  cacheLife("days");
  type R = {
    Page: {
      media: {
        id: number;
        title: { english: string | null; romaji: string };
        characters: {
          nodes: {
            id: number;
            name: { full: string; native: string | null };
            image: { large: string | null };
          }[];
        };
      }[];
    };
  };
  const data = await gql<R>(`
    query {
      Page(perPage: 24) {
        media(type: ANIME, countryOfOrigin: "CN", sort: POPULARITY_DESC, isAdult: false) {
          id
          title { english romaji }
          characters(sort: FAVOURITES_DESC, perPage: 6) {
            nodes { id name { full native } image { large } }
          }
        }
      }
    }`);
  const seen = new Set<number>();
  return data.Page.media
    .map((m) => ({
      mediaId: m.id,
      show: m.title.english ?? m.title.romaji,
      characters: m.characters.nodes
        .filter(
          (c) =>
            c.image.large &&
            !c.image.large.includes("/default.") &&
            !/^(narrator|unknown|x)$/i.test(c.name.full.trim()) &&
            !seen.has(c.id) &&
            seen.add(c.id),
        )
        .map((c) => ({
          id: c.id,
          name: c.name.full,
          native: c.name.native,
          image: c.image.large!,
        })),
    }))
    .filter((g) => g.characters.length >= 2);
}
