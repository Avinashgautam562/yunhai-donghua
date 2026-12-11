import "server-only";
import { adminDb, sourcesAdminEnabled } from "./sources";

/**
 * A copy of AniList's answers in the database (table anilist_cache, migration 0009), so a new server instance
 * doesn't have to ask AniList for everything again, and an answer AniList gave once still works while it refuses.
 * A copy younger than FRESH_MS is used as is; an older one is refreshed, and kept if AniList fails.
 * Without the database (no secret key, or the table missing), everything goes to AniList as before.
 */
const FRESH_MS = 6 * 60 * 60_000;

type Row = { key: string; data: unknown; fetched_at: string };

async function read(keys: string[]): Promise<Map<string, Row>> {
  const out = new Map<string, Row>();
  if (!sourcesAdminEnabled || !keys.length) return out;
  try {
    for (let i = 0; i < keys.length; i += 200) {
      const { data, error } = await adminDb()
        .from("anilist_cache")
        .select("key, data, fetched_at")
        .in("key", keys.slice(i, i + 200));
      if (error) return out; // e.g. the table isn't there yet
      for (const r of data as Row[]) out.set(r.key, r);
    }
  } catch {
    // database unreachable: ask AniList
  }
  return out;
}

async function write(rows: { key: string; data: unknown }[]) {
  if (!sourcesAdminEnabled || !rows.length) return;
  try {
    const fetched_at = new Date().toISOString();
    for (let i = 0; i < rows.length; i += 100)
      await adminDb()
        .from("anilist_cache")
        .upsert(rows.slice(i, i + 100).map((r) => ({ ...r, fetched_at })));
  } catch {
    // keeping a copy is best effort
  }
}

const fresh = (r: Row) => Date.now() - Date.parse(r.fetched_at) < FRESH_MS;

/** One AniList answer under `key`: the stored copy if fresh, else AniList's (stored), else the stale copy. */
export async function stored<T>(key: string, fetch: () => Promise<T>): Promise<T> {
  const row = (await read([key])).get(key);
  if (row && fresh(row)) return row.data as T;
  try {
    const data = await fetch();
    await write([{ key, data }]);
    return data;
  } catch (e) {
    if (row) return row.data as T;
    throw e;
  }
}

/** A stored copy of any age, without asking AniList; undefined when there is none. */
export async function storedOnly<T>(key: string): Promise<T | undefined> {
  return (await read([key])).get(key)?.data as T | undefined;
}

/**
 * Many items at once (`batch:<id>` keys): fresh copies as they are, the rest from AniList in one go (stored);
 * if AniList fails, stale copies stand in and items never fetched are left out. Throws only when nothing is known.
 */
export async function storedBatch<T extends { id: number }>(
  ids: number[],
  fetch: (ids: number[]) => Promise<T[]>,
): Promise<T[]> {
  const rows = await read(ids.map((id) => `batch:${id}`));
  const have = new Map<number, T>();
  const stale: number[] = [];
  for (const id of ids) {
    const r = rows.get(`batch:${id}`);
    if (r && fresh(r)) have.set(id, r.data as T);
    else stale.push(id);
  }
  if (stale.length) {
    try {
      const got = await fetch(stale);
      await write(got.map((m) => ({ key: `batch:${m.id}`, data: m })));
      for (const m of got) have.set(m.id, m);
    } catch (e) {
      for (const id of stale) {
        const r = rows.get(`batch:${id}`);
        if (r) have.set(id, r.data as T);
      }
      if (!have.size) throw e;
    }
  }
  return ids.map((id) => have.get(id)).filter((m): m is T => m !== undefined);
}
