import "server-only";
import { adminDb } from "../sources";

/**
 * Step 3 of docs/data-model-plan.md, dual write: keep `episode_sources.episode_id` filled as videos arrive.
 *
 * Every video row with no `episode_id` is matched to its season through `show_redirects` (old page id → season),
 * its episode row is created if it's new, and `episode_id` is set. The same rule as LINK_SQL in save.ts, for the
 * few rows each import adds. Rows on a page that isn't in the model yet wait: they keep working as before and are
 * listed in the admin Shows tab.
 *
 * Never throws: a failure here must not fail an import or an admin action. It reports an error instead.
 */

export type LinkResult = {
  linked: number;
  newEpisodes: number;
  /** Pages with videos that aren't in the model yet. */
  waiting: { mediaId: number; rows: number }[];
  error?: string;
};

type Row = { id: string; media_id: number; episode: number; is_active: boolean; created_at: string };

const chunks = <T,>(xs: T[], n: number) =>
  Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

/** Video rows with no episode yet (paged: the API returns at most 1000 at once). */
async function unlinkedRows(): Promise<Row[]> {
  const db = adminDb();
  const rows: Row[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db
      .from("episode_sources")
      .select("id, media_id, episode, is_active, created_at")
      .is("episode_id", null)
      .order("id")
      .range(from, from + 999);
    if (error) throw new Error(`episode_sources: ${error.message}`);
    rows.push(...(data as Row[]));
    if (data.length < 1000) return rows;
  }
}

export async function linkEpisodes(): Promise<LinkResult> {
  try {
    const db = adminDb();
    const rows = await unlinkedRows();
    if (!rows.length) return { linked: 0, newEpisodes: 0, waiting: [] };

    // page id → season
    const pages = [...new Set(rows.map((r) => r.media_id))];
    const seasonOf = new Map<number, number>();
    for (const part of chunks(pages, 200)) {
      const { data, error } = await db.from("show_redirects").select("from_anilist_id, season_id").in("from_anilist_id", part);
      if (error) throw new Error(`show_redirects: ${error.message}`);
      for (const r of data) seasonOf.set(r.from_anilist_id, r.season_id);
    }

    const waiting = new Map<number, number>();
    const wanted = new Map<string, { season_id: number; number: number; first_playable_at: string | null }>();
    for (const r of rows) {
      const season = seasonOf.get(r.media_id);
      if (season == null) {
        waiting.set(r.media_id, (waiting.get(r.media_id) ?? 0) + 1);
        continue;
      }
      const k = `${season}:${r.episode}`;
      const e = wanted.get(k) ?? { season_id: season, number: r.episode, first_playable_at: null };
      if (r.is_active && (!e.first_playable_at || r.created_at < e.first_playable_at)) e.first_playable_at = r.created_at;
      wanted.set(k, e);
    }

    // the episodes that already exist, then the new ones
    const idOf = new Map<string, number>();
    const seasons = [...new Set([...wanted.values()].map((e) => e.season_id))];
    for (const part of chunks(seasons, 100)) {
      for (let from = 0; ; from += 1000) {
        const { data, error } = await db
          .from("episodes")
          .select("id, season_id, number")
          .in("season_id", part)
          .order("id")
          .range(from, from + 999);
        if (error) throw new Error(`episodes: ${error.message}`);
        for (const e of data) idOf.set(`${e.season_id}:${e.number}`, e.id);
        if (data.length < 1000) break;
      }
    }
    const fresh = [...wanted].filter(([k]) => !idOf.has(k)).map(([, e]) => e);
    for (const part of chunks(fresh, 500)) {
      const { data, error } = await db.from("episodes").insert(part).select("id, season_id, number");
      if (error) throw new Error(`episodes: ${error.message}`);
      for (const e of data) idOf.set(`${e.season_id}:${e.number}`, e.id);
    }

    // point the rows at their episodes: one update per episode (an import adds a handful)
    const byEpisode = new Map<number, string[]>();
    for (const r of rows) {
      const season = seasonOf.get(r.media_id);
      const id = season == null ? undefined : idOf.get(`${season}:${r.episode}`);
      if (id != null) byEpisode.set(id, [...(byEpisode.get(id) ?? []), r.id]);
    }
    let linked = 0;
    for (const [episodeId, ids] of byEpisode) {
      const { error } = await db.from("episode_sources").update({ episode_id: episodeId }).in("id", ids).is("episode_id", null);
      if (error) throw new Error(`episode_sources: ${error.message}`);
      linked += ids.length;
    }

    return {
      linked,
      newEpisodes: fresh.length,
      waiting: [...waiting].map(([mediaId, n]) => ({ mediaId, rows: n })).sort((a, b) => b.rows - a.rows),
    };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    console.error("[model] linkEpisodes:", error);
    return { linked: 0, newEpisodes: 0, waiting: [], error };
  }
}

/** For the admin Shows tab: pages whose videos aren't in the model yet. Read-only. */
export async function waitingPages(): Promise<{ mediaId: number; rows: number }[]> {
  const rows = await unlinkedRows();
  const n = new Map<number, number>();
  for (const r of rows) n.set(r.media_id, (n.get(r.media_id) ?? 0) + 1);
  return [...n].map(([mediaId, c]) => ({ mediaId, rows: c })).sort((a, b) => b.rows - a.rows);
}
