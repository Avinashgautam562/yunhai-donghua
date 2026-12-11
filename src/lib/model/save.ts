import "server-only";
import { adminDb } from "../sources";
import type { Proposal } from "./propose";

/**
 * Step 2 of docs/data-model-plan.md: save a reviewed proposal into the tables from migration 0007.
 *
 * Episode numbers are NOT changed: every AniList id (or Yunhai page id) with videos is one season, and its episodes
 * keep the numbers the site shows today. `show_redirects` maps each old /anime/<id> to its season.
 *
 * planSave() only reads. applySave() writes the new tables only, refuses unless `shows` is empty, and deletes what
 * it inserted if any step fails (everything hangs off `shows`, so deleting a show removes its seasons, episodes,
 * names and redirects). Linking episode_sources to episodes is one SQL statement, LINK_SQL, run separately.
 */

type ShowRow = {
  slug: string;
  title_en: string | null;
  title_zh: string;
  title_pinyin: string | null;
  synopsis: string | null;
  poster_url: string | null;
  banner_url: string | null;
  status: string;
  is_published: boolean;
};
type SeasonRow = {
  slug: string; // the show's, for linking after insert
  kind: string;
  number: number | null;
  sort_order: number;
  title: string | null;
  anilist_id: number | null;
  bangumi_id: number | null;
  starts_on: string | null;
  episode_count: number | null;
  /** The old page id this season replaces: AniList id, or Yunhai's own 9000001+. */
  page_id: number;
};
type EpisodeRow = { page_id: number; number: number; first_playable_at: string | null };
type AliasRow = { slug: string; alias: string; kind: string };

export type SavePlan = {
  shows: ShowRow[];
  seasons: SeasonRow[];
  episodes: EpisodeRow[];
  aliases: AliasRow[];
  stats: {
    shows: number;
    seasons: number;
    episodes: number;
    aliases: number;
    redirects: number;
    sourceRows: number;
    sourceRowsLinked: number;
    /** Video rows whose page id has no season: they keep working as now, unlinked. */
    unlinked: { mediaId: number; rows: number }[];
  };
  /** Rows the database would refuse (check constraints), dropped or corrected here. */
  problems: string[];
};

const https = (u: string | null) => (u && /^https:\/\//.test(u) && u.length <= 1000 ? u : null);
const cut = (s: string | null | undefined, n: number) => (s ? s.slice(0, n) : null);

/** Every episode_sources row (all of them, active or not), paged: the API returns at most 1000 at once. */
async function allSourceRows() {
  const db = adminDb();
  const rows: { media_id: number; episode: number; is_active: boolean; created_at: string }[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db
      .from("episode_sources")
      .select("media_id, episode, is_active, created_at")
      .order("id")
      .range(from, from + 999);
    if (error) throw new Error(`episode_sources: ${error.message}`);
    rows.push(...data);
    if (data.length < 1000) return rows;
  }
}

export async function planSave(p: Proposal): Promise<SavePlan> {
  const problems: string[] = [];
  const shows: ShowRow[] = [];
  const seasons: SeasonRow[] = [];
  const aliases: AliasRow[] = [];
  const pageIds = new Set<number>();

  for (const s of p.shows) {
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(s.slug) || s.slug.length > 80) {
      problems.push(`Show "${s.titleZh}": bad slug ${s.slug}, left out`);
      continue;
    }
    shows.push({
      slug: s.slug,
      title_en: cut(s.titleEn, 300),
      title_zh: cut(s.titleZh, 300) || s.slug,
      title_pinyin: cut(s.titlePinyin, 300),
      synopsis: cut(s.synopsis, 10000),
      poster_url: https(s.posterUrl),
      banner_url: https(s.bannerUrl),
      status: s.status,
      is_published: true,
    });
    for (const x of s.seasons) {
      const page = x.anilistId ?? x.localId;
      if (!page) continue;
      if (pageIds.has(page)) {
        problems.push(`Page ${page} is in two shows: kept in the first, left out of ${s.slug}`);
        continue;
      }
      pageIds.add(page);
      seasons.push({
        slug: s.slug,
        kind: x.kind,
        number: x.number && x.number > 0 ? x.number : null,
        sort_order: x.sortOrder,
        title: cut(x.native ?? x.title, 300),
        anilist_id: x.anilistId,
        bangumi_id: x.bangumiId,
        starts_on: x.startsOn,
        episode_count: x.episodeCount && x.episodeCount > 0 ? x.episodeCount : null,
        page_id: page,
      });
    }
    const seen = new Set<string>();
    for (const a of s.aliases) {
      if (seen.has(a.alias) || !a.alias.trim()) continue;
      seen.add(a.alias);
      aliases.push({ slug: s.slug, alias: a.alias.slice(0, 300), kind: a.kind });
    }
  }

  // Bangumi ids are unique across seasons
  const bgm = new Map<number, string>();
  for (const x of seasons)
    if (x.bangumi_id != null) {
      if (bgm.has(x.bangumi_id)) {
        problems.push(`Bangumi ${x.bangumi_id} on two seasons (${bgm.get(x.bangumi_id)}, ${x.slug}): second one cleared`);
        x.bangumi_id = null;
      } else bgm.set(x.bangumi_id, x.slug);
    }

  // one episode per (page, number) that has a video; first playable = earliest active video
  const sources = await allSourceRows();
  const eps = new Map<string, EpisodeRow>();
  const unlinked = new Map<number, number>();
  let linked = 0;
  for (const r of sources) {
    if (!pageIds.has(r.media_id)) {
      unlinked.set(r.media_id, (unlinked.get(r.media_id) ?? 0) + 1);
      continue;
    }
    linked++;
    const k = `${r.media_id}:${r.episode}`;
    const e = eps.get(k) ?? { page_id: r.media_id, number: r.episode, first_playable_at: null };
    if (r.is_active && (!e.first_playable_at || r.created_at < e.first_playable_at)) e.first_playable_at = r.created_at;
    eps.set(k, e);
  }
  const episodes = [...eps.values()];

  return {
    shows,
    seasons,
    episodes,
    aliases,
    stats: {
      shows: shows.length,
      seasons: seasons.length,
      episodes: episodes.length,
      aliases: aliases.length,
      redirects: seasons.length,
      sourceRows: sources.length,
      sourceRowsLinked: linked,
      unlinked: [...unlinked].map(([mediaId, rows]) => ({ mediaId, rows })).sort((a, b) => b.rows - a.rows),
    },
    problems,
  };
}

const chunks = <T,>(xs: T[], n: number) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

/** Writes the plan into the new tables. First fill only: refuses if `shows` already has rows. */
export async function applySave(plan: SavePlan) {
  const db = adminDb();
  const { count, error: countError } = await db.from("shows").select("id", { count: "exact", head: true });
  if (countError) throw new Error(`shows: ${countError.message}`);
  if (count) throw new Error(`shows already has ${count} rows: this first fill only runs on empty tables`);

  const showIds = new Map<string, number>();
  try {
    for (const part of chunks(plan.shows, 200)) {
      const { data, error } = await db.from("shows").insert(part).select("id, slug");
      if (error) throw new Error(`shows: ${error.message}`);
      for (const r of data) showIds.set(r.slug, r.id);
    }

    const seasonIds = new Map<number, number>(); // page id → season id
    for (const part of chunks(plan.seasons, 300)) {
      const { data, error } = await db
        .from("seasons")
        .insert(
          part.map((x) => ({
            show_id: showIds.get(x.slug)!,
            kind: x.kind,
            number: x.number,
            sort_order: x.sort_order,
            title: x.title,
            anilist_id: x.anilist_id,
            bangumi_id: x.bangumi_id,
            starts_on: x.starts_on,
            episode_count: x.episode_count,
          })),
        )
        .select("id, show_id, sort_order");
      if (error) throw new Error(`seasons: ${error.message}`);
      // match back by (show, sort order): unique within a show
      const byKey = new Map(data.map((r) => [`${r.show_id}:${r.sort_order}`, r.id as number]));
      for (const x of part) seasonIds.set(x.page_id, byKey.get(`${showIds.get(x.slug)}:${x.sort_order}`)!);
    }

    for (const part of chunks(plan.seasons, 500)) {
      const { error } = await db
        .from("show_redirects")
        .insert(part.map((x) => ({ from_anilist_id: x.page_id, season_id: seasonIds.get(x.page_id)! })));
      if (error) throw new Error(`show_redirects: ${error.message}`);
    }

    for (const part of chunks(plan.aliases, 500)) {
      const { error } = await db
        .from("show_aliases")
        .insert(part.map((a) => ({ show_id: showIds.get(a.slug)!, alias: a.alias, kind: a.kind })));
      if (error) throw new Error(`show_aliases: ${error.message}`);
    }

    for (const part of chunks(plan.episodes, 1000)) {
      const { error } = await db.from("episodes").insert(
        part.map((e) => ({
          season_id: seasonIds.get(e.page_id)!,
          number: e.number,
          first_playable_at: e.first_playable_at,
        })),
      );
      if (error) throw new Error(`episodes: ${error.message}`);
    }
  } catch (e) {
    // undo: deleting the shows removes everything inserted under them
    const ids = [...showIds.values()];
    for (const part of chunks(ids, 200)) await db.from("shows").delete().in("id", part);
    throw e;
  }
  return { shows: showIds.size };
}

/** Run once in the SQL editor after applySave: points every video row at its episode. Changes only episode_id. */
export const LINK_SQL = `update public.episode_sources es
   set episode_id = e.id
  from public.show_redirects r
  join public.episodes e on e.season_id = r.season_id
 where r.from_anilist_id = es.media_id
   and e.number = es.episode
   and es.episode_id is distinct from e.id;`;
