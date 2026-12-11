import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { getCatalogue, type CatalogueShow } from "../catalogue";
import { publicDb, SOURCES_TAG } from "../sources";
import { defaultSeason, getAllModelShows, MODEL_TAG, showName } from "./read";

/**
 * Search entries for whole shows (data model step 6c): one per show in the shows model, shaped like a catalogue
 * entry so the same matching applies. Built from the database only (names, aliases, poster, status), so search
 * keeps working when AniList refuses requests. Its id is the page id of the season the show page opens on (so links
 * go to /donghua/<slug>). AniList's details (genres, score, popularity) are merged in where the catalogue is at hand.
 */
export type ShowEntry = CatalogueShow & { pageIds: number[] };

const STATUS: Record<string, string> = {
  airing: "RELEASING",
  finished: "FINISHED",
  upcoming: "NOT_YET_RELEASED",
  hiatus: "HIATUS",
};

async function aliasesByShow(): Promise<Map<number, string[]>> {
  const out = new Map<number, string[]>();
  for (let from = 0; ; from += 1000) {
    const r = await publicDb()
      .from("show_aliases")
      .select("show_id, alias")
      .order("show_id")
      .order("alias")
      .range(from, from + 999);
    if (r.error) throw new Error(`show_aliases: ${r.error.message}`);
    for (const x of r.data) out.set(x.show_id, [...(out.get(x.show_id) ?? []), x.alias]);
    if (r.data.length < 1000) break;
  }
  return out;
}

/** Every show with videos on Yunhai, from the database only. Ranked among equals by episodes on Yunhai. */
export async function getShowCatalogue(): Promise<ShowEntry[]> {
  "use cache";
  cacheTag(MODEL_TAG, SOURCES_TAG);
  cacheLife("hours");
  const [shows, aliases] = await Promise.all([getAllModelShows(), aliasesByShow()]);
  const out: ShowEntry[] = [];
  for (const show of shows) {
    const opens = defaultSeason(show);
    const onYunhai = show.seasons.reduce((n, s) => n + s.episodes, 0);
    if (!opens?.pageId || !onYunhai) continue;
    const titles = show.seasons.map((s) => s.title).filter((t): t is string => Boolean(t));
    out.push({
      id: opens.pageId,
      title: { english: show.titleEn, romaji: show.titlePinyin, native: show.titleZh },
      synonyms: [...new Set([showName(show), ...(aliases.get(show.id) ?? []), ...titles])],
      coverImage: { extraLarge: show.posterUrl, large: show.posterUrl, color: null },
      bannerImage: null,
      genres: [],
      averageScore: null,
      popularity: onYunhai,
      episodes: null,
      status: show.status ? (STATUS[show.status] ?? null) : null,
      format: null,
      season: null,
      seasonYear: opens.startsOn ? Number(opens.startsOn.slice(0, 4)) : null,
      studios: { nodes: [] },
      nextAiringEpisode: null,
      description: null,
      pageIds: show.seasons.map((s) => s.pageId).filter((id): id is number => id !== null),
    });
  }
  return out;
}

/**
 * What search matches against, and every page id each entry stands for.
 * `withAniList`: also use the AniList catalogue, if it can be had: its genres, scores and popularity for the shows,
 * and pages on Yunhai not in the shows model yet. The search box skips it, so it never waits on AniList.
 */
export async function searchEntries(withAniList: boolean): Promise<{ entries: CatalogueShow[]; covered: Map<number, number[]> }> {
  const [shows, catalogue] = await Promise.all([
    getShowCatalogue().catch((e) => {
      console.error("[search] shows:", e);
      return [] as ShowEntry[];
    }),
    withAniList
      ? getCatalogue().catch((e) => {
          console.error("[search] catalogue:", e);
          return [] as CatalogueShow[];
        })
      : ([] as CatalogueShow[]),
  ]);
  const byId = new Map(catalogue.map((m) => [m.id, m]));
  const covered = new Map<number, number[]>();
  const inModel = new Set<number>();
  const entries: CatalogueShow[] = shows.map(({ pageIds, ...s }) => {
    covered.set(s.id, pageIds);
    for (const id of pageIds) inModel.add(id);
    const seasons = pageIds.map((id) => byId.get(id)).filter((m): m is CatalogueShow => Boolean(m));
    if (!seasons.length) return s;
    const rep = byId.get(s.id) ?? seasons[0];
    return {
      ...s,
      synonyms: [...new Set([...s.synonyms, ...seasons.flatMap((m) => [m.title.english, m.title.romaji, m.title.native, ...m.synonyms])])].filter(
        (n): n is string => Boolean(n),
      ),
      genres: [...new Set(seasons.flatMap((m) => m.genres))],
      averageScore: rep.averageScore,
      popularity: Math.max(...seasons.map((m) => m.popularity ?? 0)),
      format: rep.format,
      seasonYear: rep.seasonYear ?? s.seasonYear,
      studios: rep.studios,
      coverImage: { ...s.coverImage, color: rep.coverImage.color },
    };
  });
  return { entries: [...entries, ...catalogue.filter((m) => !inModel.has(m.id))], covered };
}
