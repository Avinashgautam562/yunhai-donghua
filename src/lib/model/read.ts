import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { adminDb, publicDb } from "../sources";

/**
 * Reading the shows model (docs/data-model-plan.md) for the /donghua pages. Published shows only.
 * Cached for an hour; the "model" tag refreshes it when the model changes.
 */
export const MODEL_TAG = "model";

export type ModelSeason = {
  id: number;
  kind: "season" | "arc" | "film" | "special" | "recap";
  number: number | null;
  sortOrder: number;
  title: string | null;
  anilistId: number | null;
  /** Today's /anime/<id> page for this season: AniList id, or Yunhai's own 9000001+. */
  pageId: number | null;
  startsOn: string | null;
  /** Episodes with a video on Yunhai. */
  episodes: number;
  /** In URLs: "3" for season 3, "3-2" for its second part, "arc-4", "film-1", "special-2". */
  key: string;
};

export type ModelShow = {
  id: number;
  slug: string;
  titleEn: string | null;
  titleZh: string;
  titlePinyin: string | null;
  status: string | null;
  posterUrl: string | null;
  seasons: ModelSeason[];
};

/** URL keys, unique within a show: seasons by number (a second part gets "-2"), the rest by kind and count. */
export function seasonKeys(seasons: Pick<ModelSeason, "kind" | "number">[]): string[] {
  const used = new Map<string, number>();
  return seasons.map((s) => {
    const base = s.kind === "season" && s.number ? String(s.number) : s.kind;
    const n = (used.get(base) ?? 0) + 1;
    used.set(base, n);
    return s.kind === "season" && s.number ? (n === 1 ? base : `${base}-${n}`) : `${base}-${n}`;
  });
}

function withKeys(seasons: Omit<ModelSeason, "key">[]): ModelSeason[] {
  const keys = seasonKeys(seasons);
  return seasons.map((s, i) => ({ ...s, key: keys[i] }));
}

const SHOW_COLUMNS =
  "id, slug, title_en, title_zh, title_pinyin, status, poster_url, seasons(id, kind, number, sort_order, title, anilist_id, starts_on, episodes(count))";

type SeasonRow = {
  id: number;
  kind: ModelSeason["kind"];
  number: number | null;
  sort_order: number;
  title: string | null;
  anilist_id: number | null;
  starts_on: string | null;
  episodes: { count: number }[];
};
type ShowRow = {
  id: number;
  slug: string;
  title_en: string | null;
  title_zh: string;
  title_pinyin: string | null;
  status: string | null;
  poster_url: string | null;
  seasons: SeasonRow[] | null;
};

/** Each season's old page id (server-only table), for the given season ids, or all of them. */
async function pageIds(seasonIds?: number[]): Promise<Map<number, number>> {
  const pages = new Map<number, number>();
  if (seasonIds && !seasonIds.length) return pages;
  for (let from = 0; ; from += 1000) {
    let q = adminDb().from("show_redirects").select("from_anilist_id, season_id");
    if (seasonIds) q = q.in("season_id", seasonIds);
    const r = await q.order("from_anilist_id").range(from, from + 999);
    if (r.error) throw new Error(`show_redirects: ${r.error.message}`);
    for (const x of r.data) pages.set(x.season_id, x.from_anilist_id);
    if (r.data.length < 1000) break;
  }
  return pages;
}

function toModelShow(data: ShowRow, pages: Map<number, number>): ModelShow {
  const rows = [...(data.seasons ?? [])].sort((a, b) => a.sort_order - b.sort_order);
  return {
    id: data.id,
    slug: data.slug,
    titleEn: data.title_en,
    titleZh: data.title_zh,
    titlePinyin: data.title_pinyin,
    status: data.status,
    posterUrl: data.poster_url,
    seasons: withKeys(
      rows.map((x) => ({
        id: x.id,
        kind: x.kind,
        number: x.number,
        sortOrder: x.sort_order,
        title: x.title,
        anilistId: x.anilist_id,
        pageId: pages.get(x.id) ?? x.anilist_id,
        startsOn: x.starts_on,
        episodes: x.episodes[0]?.count ?? 0,
      })),
    ),
  };
}

export async function getModelShow(slug: string): Promise<ModelShow | null> {
  "use cache";
  cacheTag(MODEL_TAG);
  cacheLife("hours");
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) || slug.length > 80) return null;
  const { data, error } = await publicDb().from("shows").select(SHOW_COLUMNS).eq("slug", slug).maybeSingle();
  if (error) throw new Error(`shows: ${error.message}`);
  if (!data) return null;
  const row = data as ShowRow;
  return toModelShow(row, await pageIds((row.seasons ?? []).map((x) => x.id)));
}

/** Every published show, for links and the sitemap. One cached read. */
export async function getAllModelShows(): Promise<ModelShow[]> {
  "use cache";
  cacheTag(MODEL_TAG);
  cacheLife("hours");
  // Supabase sends at most 1,000 rows a request: read in pages until a short one.
  const rows: ShowRow[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await publicDb().from("shows").select(SHOW_COLUMNS).order("id").range(from, from + 999);
    if (error) throw new Error(`shows: ${error.message}`);
    rows.push(...(data as ShowRow[]));
    if (data.length < 1000) break;
  }
  const pages = await pageIds();
  return rows.map((row) => toModelShow(row, pages));
}

/** The show's name for titles: English, else pinyin, else Chinese. */
export const showName = (show: ModelShow) => show.titleEn || show.titlePinyin || show.titleZh;

/** The season the show page opens on: the newest numbered season with videos, else any with videos, else the first. */
export function defaultSeason(show: ModelShow): ModelSeason | null {
  const playable = show.seasons.filter((s) => s.episodes > 0 && s.pageId);
  return (
    [...playable].reverse().find((s) => s.kind === "season") ??
    playable.at(-1) ??
    show.seasons.find((s) => s.pageId) ??
    null
  );
}
