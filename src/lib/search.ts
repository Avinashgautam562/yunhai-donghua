import "server-only";
import { searchMedia, type Media } from "./anilist";
import { getCatalogue, matchCatalogue } from "./catalogue";
import { spacedPinyin } from "./pinyin";
import { getSourceIndex } from "./sources";

export type SearchResult = {
  results: Media[];
  /** AniList couldn't be reached: only shows on Yunhai could be searched (maybe none). */
  failed: boolean;
};

/**
 * The full search: shows on Yunhai that match (also by joined pinyin or initials) first, then AniList's
 * results. If AniList finds nothing for joined pinyin ("xianni"), it asks again with the syllables spaced.
 */
export async function searchDonghua(q: string, genre: string): Promise<SearchResult> {
  if (!q) {
    try {
      return { results: await searchMedia("", genre), failed: false };
    } catch (e) {
      console.error("[search]", e);
      return { results: [], failed: true };
    }
  }
  const [remote, catalogue] = await Promise.all([
    searchMedia(q, genre).catch((e) => {
      console.error("[search]", e);
      return null;
    }),
    getCatalogue().catch((e) => {
      console.error("[search] catalogue:", e);
      return [];
    }),
  ]);
  let anilist = remote;
  const spaced = spacedPinyin(q);
  if (anilist && anilist.length === 0 && spaced)
    anilist = await searchMedia(spaced, genre).catch(() => []);
  let local = matchCatalogue(catalogue, q);
  if (genre) local = local.filter((m) => m.genres.includes(genre));
  const seen = new Set<number>();
  const results = [...local, ...(anilist ?? [])].filter((m) => !seen.has(m.id) && seen.add(m.id));
  return { results, failed: anilist === null };
}

export type Suggestion = {
  id: number;
  title: string;
  sub: string;
  cover: string | null;
  onYunhai: boolean;
};

/** Up to 7 quick suggestions while typing: shows on Yunhai first, AniList only to fill a short list. */
export async function suggest(q: string): Promise<{ results: Suggestion[]; partial: boolean }> {
  let partial = false;
  const catalogue = await getCatalogue().catch((e) => {
    console.error("[search] catalogue:", e);
    partial = true;
    return [];
  });
  let list: Media[] = matchCatalogue(catalogue, q).slice(0, 7);
  // two Chinese characters are already a full name (仙逆), two letters aren't
  if (list.length < 4 && (q.length >= 3 || /\p{Script=Han}/u.test(q))) {
    let more = await searchMedia(q, "").catch(() => {
      partial = true;
      return [] as Media[];
    });
    const spaced = spacedPinyin(q);
    if (!more.length && spaced) more = await searchMedia(spaced, "").catch(() => [] as Media[]);
    const seen = new Set(list.map((m) => m.id));
    list = [...list, ...more.filter((m) => !seen.has(m.id))].slice(0, 7);
  }
  const index = await getSourceIndex().catch(() => ({}) as Record<number, unknown>);
  const results = list.map((m) => ({
    id: m.id,
    title: m.title.english || m.title.romaji || m.title.native || "Untitled",
    sub: [m.title.native, m.seasonYear, m.format?.replace("_", " ")].filter(Boolean).join(" · "),
    cover: m.coverImage.large,
    onYunhai: m.id in index,
  }));
  return { results, partial };
}
