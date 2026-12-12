import "server-only";
import { adminDb } from "../sources";

/**
 * Step 7 of docs/data-model-plan.md (option A): the old columns `episode_sources.media_id` / `episode` stay, so
 * they must keep agreeing with the new `episode_id`. The site still plays videos by page id + episode number,
 * so those two columns are the truth and `episode_id` is what drifts (e.g. after a hand-made SQL or REST fix).
 *
 * A linked row agrees when show_redirects maps its media_id to the episode's season and the episode's number
 * equals its `episode`. Read-only; `relinkRows` re-links the rows the admin chooses to fix.
 */

export type Mismatch = {
  id: string;
  mediaId: number;
  episode: number;
  episodeId: number;
  /** wrong-season: the episode belongs to another page; wrong-number: same page, other episode; no-page: the page isn't in the model. */
  kind: "wrong-season" | "wrong-number" | "no-page";
  /** What the row is linked to now. */
  linkedSeason: number | null;
  linkedNumber: number | null;
  /** The season its media_id belongs to. */
  expectedSeason: number | null;
};

export type ConsistencyReport = {
  checkedAt: string;
  linked: number;
  unlinked: number;
  mismatches: Mismatch[];
};

const chunks = <T,>(xs: T[], n: number) =>
  Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

/** Read every row of a table in pages (the API returns at most 1000 at once). */
async function readAll<T>(table: string, columns: string, order: string): Promise<T[]> {
  const db = adminDb();
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from(table).select(columns).order(order).range(from, from + 999);
    if (error) throw new Error(`${table}: ${error.message}`);
    out.push(...(data as T[]));
    if (data.length < 1000) return out;
  }
}

export type SourceRow = { id: string; media_id: number; episode: number; episode_id: number | null };
export type EpisodeRow = { id: number; season_id: number; number: number };
export type RedirectRow = { from_anilist_id: number; season_id: number };

export async function checkConsistency(): Promise<ConsistencyReport> {
  const [rows, episodes, redirects] = await Promise.all([
    readAll<SourceRow>("episode_sources", "id, media_id, episode, episode_id", "id"),
    readAll<EpisodeRow>("episodes", "id, season_id, number", "id"),
    readAll<RedirectRow>("show_redirects", "from_anilist_id, season_id", "from_anilist_id"),
  ]);
  return { checkedAt: new Date().toISOString(), ...compare(rows, episodes, redirects) };
}

/** The comparison itself, without the database (so it can be tried on made-up rows). */
export function compare(rows: SourceRow[], episodes: EpisodeRow[], redirects: RedirectRow[]) {
  const episodeById = new Map(episodes.map((e) => [e.id, e]));
  const seasonOf = new Map(redirects.map((r) => [r.from_anilist_id, r.season_id]));

  const mismatches: Mismatch[] = [];
  let linked = 0;
  let unlinked = 0;
  for (const r of rows) {
    if (r.episode_id == null) {
      unlinked++;
      continue;
    }
    linked++;
    const e = episodeById.get(r.episode_id); // the foreign key keeps this filled; missing only mid-delete
    const expected = seasonOf.get(r.media_id) ?? null;
    const base = {
      id: r.id,
      mediaId: r.media_id,
      episode: r.episode,
      episodeId: r.episode_id,
      linkedSeason: e?.season_id ?? null,
      linkedNumber: e?.number ?? null,
      expectedSeason: expected,
    };
    if (expected == null) mismatches.push({ ...base, kind: "no-page" });
    else if (!e || e.season_id !== expected) mismatches.push({ ...base, kind: "wrong-season" });
    else if (e.number !== r.episode) mismatches.push({ ...base, kind: "wrong-number" });
  }
  mismatches.sort((a, b) => a.mediaId - b.mediaId || a.episode - b.episode);
  return { linked, unlinked, mismatches };
}

/**
 * Clear `episode_id` on the given rows, but only where it still points at the episode the report saw (so a row
 * that changed since is left alone). The caller then runs linkEpisodes() to link them to the right episode.
 */
export async function unlinkRows(rows: { id: string; episodeId: number }[]): Promise<number> {
  const db = adminDb();
  const byEpisode = new Map<number, string[]>();
  for (const r of rows) byEpisode.set(r.episodeId, [...(byEpisode.get(r.episodeId) ?? []), r.id]);
  let n = 0;
  for (const [episodeId, ids] of byEpisode) {
    for (const part of chunks(ids, 200)) {
      const { data, error } = await db
        .from("episode_sources")
        .update({ episode_id: null })
        .in("id", part)
        .eq("episode_id", episodeId)
        .select("id");
      if (error) throw new Error(`episode_sources: ${error.message}`);
      n += data.length;
    }
  }
  return n;
}
