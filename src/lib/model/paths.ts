import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import type { PagePaths } from "../links";
import { adminDb, publicDb } from "../sources";
import { MODEL_TAG, seasonKeys, type ModelSeason } from "./read";

/**
 * Links point at /donghua/<slug>/<season> only once the site switches over (docs/data-model-plan.md, step 6).
 * Until then pagePaths() returns nothing and every link stays /anime/<id>.
 */
export const MODEL_URLS = false;

/** Every page id in the shows model → its season's path. One cached read of shows, seasons and show_redirects. */
export async function allPagePaths(): Promise<PagePaths> {
  "use cache";
  cacheTag(MODEL_TAG);
  cacheLife("hours");
  const db = publicDb();
  const shows = await db
    .from("shows")
    .select("slug, seasons(id, kind, number, sort_order, anilist_id)")
    .range(0, 4999);
  if (shows.error) throw new Error(`shows: ${shows.error.message}`);

  const seasonOf = new Map<number, number>(); // season id → page id
  for (let from = 0; ; from += 1000) {
    const r = await adminDb()
      .from("show_redirects")
      .select("from_anilist_id, season_id")
      .order("from_anilist_id")
      .range(from, from + 999);
    if (r.error) throw new Error(`show_redirects: ${r.error.message}`);
    for (const x of r.data) seasonOf.set(x.season_id, x.from_anilist_id);
    if (r.data.length < 1000) break;
  }

  type Row = { id: number; kind: ModelSeason["kind"]; number: number | null; sort_order: number; anilist_id: number | null };
  const out: PagePaths = {};
  for (const show of shows.data) {
    const rows = ((show.seasons ?? []) as Row[]).sort((a, b) => a.sort_order - b.sort_order);
    const keys = seasonKeys(rows.map((x) => ({ kind: x.kind, number: x.number })));
    rows.forEach((x, i) => {
      const page = seasonOf.get(x.id) ?? x.anilist_id;
      if (page) out[page] = `/donghua/${show.slug}/${keys[i]}`;
    });
  }
  return out;
}

/** Paths for the page ids on one page (empty until the switch). Never throws: a missing path keeps /anime/<id>. */
export async function pagePaths(ids: Iterable<number>): Promise<PagePaths> {
  if (!MODEL_URLS) return {};
  const all = await allPagePaths().catch(() => ({}) as PagePaths);
  const out: PagePaths = {};
  for (const id of ids) if (all[id]) out[id] = all[id];
  return out;
}
