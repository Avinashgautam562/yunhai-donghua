import "server-only";
import type { PagePaths } from "../links";
import { defaultSeason, getAllModelShows } from "./read";

/**
 * Links point at /donghua/<slug>/<season> once the site has switched over (docs/data-model-plan.md, step 6).
 * Set to false to send every link back to /anime/<id> (Proxy then stops redirecting too).
 */
export const MODEL_URLS = true;

/** Every page id in the shows model → its show link and season path (see PagePaths). */
export async function allPagePaths(): Promise<PagePaths> {
  const out: PagePaths = {};
  for (const show of await getAllModelShows()) {
    const opens = defaultSeason(show)?.key;
    for (const s of show.seasons) {
      if (!s.pageId) continue;
      const season = `/donghua/${show.slug}/${s.key}`;
      out[s.pageId] = { show: s.key === opens ? `/donghua/${show.slug}` : season, season };
    }
  }
  return out;
}

/** Paths for the page ids on one page. Never throws: a missing path keeps /anime/<id>. */
export async function pagePaths(ids: Iterable<number>): Promise<PagePaths> {
  if (!MODEL_URLS) return {};
  const all = await allPagePaths().catch(() => ({}) as PagePaths);
  const out: PagePaths = {};
  for (const id of ids) if (all[id]) out[id] = all[id];
  return out;
}
