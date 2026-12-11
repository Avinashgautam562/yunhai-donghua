import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { getCatalogue, type CatalogueShow } from "../catalogue";
import { publicDb, SOURCES_TAG } from "../sources";
import { defaultSeason, getAllModelShows, MODEL_TAG } from "./read";

/**
 * Search entries for whole shows (data model step 6c): one per show in the shows model, shaped like a catalogue
 * entry so the same matching applies. Its id is the page id of the season the show page opens on (so links go to
 * /donghua/<slug>), its title is the show's, and its other names are every alias in show_aliases.
 */
export type ShowEntry = CatalogueShow & { pageIds: number[] };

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

export async function getShowCatalogue(): Promise<ShowEntry[]> {
  "use cache";
  cacheTag(MODEL_TAG, SOURCES_TAG);
  cacheLife("hours");
  const [shows, aliases, catalogue] = await Promise.all([getAllModelShows(), aliasesByShow(), getCatalogue()]);
  const byId = new Map(catalogue.map((m) => [m.id, m]));
  const out: ShowEntry[] = [];
  for (const show of shows) {
    const pageIds = show.seasons.map((s) => s.pageId).filter((id): id is number => id !== null);
    const opens = defaultSeason(show)?.pageId;
    // the card shows the season the show page opens on; a show with no season on Yunhai isn't listed here
    const rep = (opens && byId.get(opens)) || pageIds.map((id) => byId.get(id)).find(Boolean);
    if (!rep) continue;
    const seasons = pageIds.map((id) => byId.get(id)).filter((m): m is CatalogueShow => Boolean(m));
    out.push({
      ...rep,
      title: { english: show.titleEn, romaji: show.titlePinyin, native: show.titleZh },
      synonyms: [...new Set([...(aliases.get(show.id) ?? []), ...seasons.flatMap((m) => [m.title.english, m.title.romaji, m.title.native, ...m.synonyms])])].filter(
        (n): n is string => Boolean(n),
      ),
      popularity: Math.max(...seasons.map((m) => m.popularity ?? 0)),
      genres: [...new Set(seasons.flatMap((m) => m.genres))],
      pageIds,
    });
  }
  return out;
}

/**
 * What search matches against: whole shows, plus any page on Yunhai not in the shows model yet (new pages wait for
 * an admin), as before. Falls back to the plain page catalogue if the model can't be read.
 */
export async function searchEntries(): Promise<{ entries: CatalogueShow[]; covered: Map<number, number[]> }> {
  const catalogue = await getCatalogue();
  const shows = await getShowCatalogue().catch((e) => {
    console.error("[search] shows:", e);
    return [] as ShowEntry[];
  });
  const covered = new Map<number, number[]>(); // entry id → every page id it stands for
  const inModel = new Set<number>();
  for (const s of shows) {
    covered.set(s.id, s.pageIds);
    for (const id of s.pageIds) inModel.add(id);
  }
  return { entries: [...shows, ...catalogue.filter((m) => !inModel.has(m.id))], covered };
}
