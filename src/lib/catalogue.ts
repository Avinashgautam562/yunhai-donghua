import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { gql, type Media } from "./anilist";
import { getLocalShows, isLocalId, namesOf, toMedia } from "./local-shows";
import { initialsOf } from "./pinyin";
import { getSourceIndex, SOURCES_TAG } from "./sources";

/**
 * The shows that have episodes on Yunhai, with search keys, for instant suggestions and for search
 * fallbacks AniList's own search misses (joined-up pinyin like "xianni", initials like "btth" or "dpcq").
 */

export type CatalogueShow = Media & { synonyms: string[] };

const FIELDS = `
  id
  title { romaji english native }
  synonyms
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
`;

/** After a failed build, this server instance waits this long before asking AniList again. */
const RETRY_AFTER_MS = 2 * 60_000;
let failedAt = 0;
let building: Promise<CatalogueShow[]> | null = null;

/**
 * The catalogue, built at most once at a time per server instance. A failed build (AniList busy) isn't retried for
 * two minutes: every search would otherwise start its own ~11 AniList requests and keep the rate limit tripped.
 */
export async function getCatalogue(): Promise<CatalogueShow[]> {
  if (Date.now() - failedAt < RETRY_AFTER_MS) throw new Error("catalogue: AniList was busy, trying again shortly");
  building ??= buildCatalogue()
    .catch((e) => {
      failedAt = Date.now();
      throw e;
    })
    .finally(() => {
      building = null;
    });
  return building;
}

async function buildCatalogue(): Promise<CatalogueShow[]> {
  "use cache";
  cacheTag(SOURCES_TAG);
  cacheLife("hours");
  const all = Object.keys(await getSourceIndex()).map(Number);
  const ids = all.filter((id) => !isLocalId(id));
  // Yunhai's own pages, with their extra names
  const local: CatalogueShow[] = (await getLocalShows())
    .filter((s) => !s.movedTo && all.includes(s.id))
    .map((s) => ({ ...toMedia(s), synonyms: namesOf(s) }));
  const chunks: number[][] = [];
  for (let i = 0; i < ids.length; i += 50) chunks.push(ids.slice(i, i + 50));
  // one request at a time: all at once trips AniList's rate limit
  const out: CatalogueShow[] = [...local];
  for (const c of chunks) {
    const page = await gql<{ Page: { media: Omit<CatalogueShow, "description">[] } }>(
      `query ($ids: [Int]) { Page(perPage: 50) { media(id_in: $ids, type: ANIME) { ${FIELDS} } } }`,
      { ids: c },
    );
    out.push(...page.Page.media.map((m) => ({ ...m, description: null })));
  }
  return out;
}

const squash = (s: string) =>
  s.normalize("NFKC").toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, "");

/** Shows on Yunhai matching the query, best first. */
export function matchCatalogue(shows: CatalogueShow[], query: string): CatalogueShow[] {
  const q = squash(query);
  if (!q) return [];
  const words = query.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const scored: { m: CatalogueShow; score: number }[] = [];
  for (const m of shows) {
    const names = [m.title.english, m.title.romaji, m.title.native, ...(m.synonyms ?? [])].filter(
      (n): n is string => Boolean(n),
    );
    let score = 0;
    for (const n of names) {
      const k = squash(n);
      if (k === q) score = Math.max(score, 100);
      else if (k.startsWith(q)) score = Math.max(score, 80);
      else if (q.length >= 2 && k.includes(q)) score = Math.max(score, 60);
      if (q.length >= 3 && /^[a-z]+$/.test(q) && initialsOf(n).some((i) => i.startsWith(q)))
        score = Math.max(score, 75);
      if (words.length > 1) {
        const nw = n.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
        // the words in order, side by side ("soul land 2" in "Soul Land 2: …"), each the start of a word;
        // not scattered ("zhu xian" must not match "Fanren Xiu Xian Zhuan")
        const run = nw.some((_, i) => words.every((w, j) => nw[i + j]?.startsWith(w)));
        if (run) score = Math.max(score, 55);
      }
    }
    if (score) scored.push({ m, score });
  }
  return scored
    .sort((a, b) => b.score - a.score || (b.m.popularity ?? 0) - (a.m.popularity ?? 0))
    .map((s) => s.m);
}
