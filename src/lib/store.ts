import "server-only";
import { promises as fs } from "node:fs";
import path from "node:path";
import { cacheLife, cacheTag } from "next/cache";
import { adminDb, sourcesAdminEnabled } from "./sources";

/**
 * Admin-curated data that AniList doesn't have.
 * Stored in Supabase (show_settings) when the secret key is set, otherwise in data/store.json.
 */

export type ManualSchedule = {
  /** Episode number (as shown on this site) that airs at anchorAt. */
  anchorEpisode: number;
  /** Unix seconds. */
  anchorAt: number;
  intervalDays: number;
};

export type ShowSettings = {
  schedule?: ManualSchedule;
  /** Added to AniList's episode numbers, e.g. season-based → absolute numbering. */
  offset?: number;
  /** Listed on the admin Coverage page even without servers (e.g. AniList wrongly says it's finished). */
  tracked?: boolean;
};

export type Store = {
  shows: Record<string, ShowSettings>;
};

export const STORE_TAG = "store";

/** Current unix time; for request-time (uncached) server code like admin pages. */
export const nowSeconds = () => Math.floor(Date.now() / 1000);
const FILE = path.join(process.cwd(), "data", "store.json");
const EMPTY: Store = { shows: {} };

type Row = {
  media_id: number;
  schedule: ManualSchedule | null;
  offset: number | null;
  tracked: boolean;
};

const toSettings = (r: Row): ShowSettings => ({
  ...(r.schedule ? { schedule: r.schedule } : {}),
  ...(r.offset ? { offset: r.offset } : {}),
  ...(r.tracked ? { tracked: true } : {}),
});
const isEmpty = (s: ShowSettings | undefined) =>
  !s || (!s.schedule && !s.offset && !s.tracked);

/** Settings live in Supabase (table show_settings); the JSON file is only a fallback for local setups without it. */
async function readRaw(): Promise<Store> {
  if (sourcesAdminEnabled) {
    const { data, error } = await adminDb()
      .from("show_settings")
      .select("media_id,schedule,offset,tracked");
    if (error) throw new Error(`show_settings: ${error.message}`);
    return {
      shows: Object.fromEntries(
        (data as Row[]).map((r) => [String(r.media_id), toSettings(r)]),
      ),
    };
  }
  try {
    const parsed = JSON.parse(await fs.readFile(FILE, "utf8"));
    return { shows: parsed.shows ?? {} };
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT")
      return structuredClone(EMPTY);
    throw err;
  }
}

async function writeRaw(before: Store, after: Store) {
  if (sourcesAdminEnabled) {
    const ids = new Set([
      ...Object.keys(before.shows),
      ...Object.keys(after.shows),
    ]);
    const upserts: Row[] = [];
    const deletes: number[] = [];
    for (const id of ids) {
      const a = after.shows[id];
      if (JSON.stringify(a ?? {}) === JSON.stringify(before.shows[id] ?? {}))
        continue;
      if (isEmpty(a)) deletes.push(Number(id));
      else
        upserts.push({
          media_id: Number(id),
          schedule: a!.schedule ?? null,
          offset: a!.offset ?? null,
          tracked: Boolean(a!.tracked),
        });
    }
    const db = adminDb();
    if (upserts.length) {
      const { error } = await db
        .from("show_settings")
        .upsert(
          upserts.map((r) => ({ ...r, updated_at: new Date().toISOString() })),
        );
      if (error) throw new Error(`show_settings: ${error.message}`);
    }
    if (deletes.length) {
      const { error } = await db
        .from("show_settings")
        .delete()
        .in("media_id", deletes);
      if (error) throw new Error(`show_settings: ${error.message}`);
    }
    return;
  }
  await fs.mkdir(path.dirname(FILE), { recursive: true });
  const tmp = `${FILE}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(after, null, 2));
  await fs.rename(tmp, FILE);
}

export async function getStore(): Promise<Store> {
  "use cache";
  cacheTag(STORE_TAG);
  cacheLife("max");
  return readRaw();
}

/** Reads the file fresh (bypassing the cache), applies the change, writes it back. Writes are serialized. */
let queue: Promise<unknown> = Promise.resolve();
export function updateStore(mutate: (s: Store) => void): Promise<void> {
  const run = queue.then(async () => {
    const before = await readRaw();
    const s = structuredClone(before);
    mutate(s);
    await writeRaw(before, s);
  });
  queue = run.catch(() => {});
  return run;
}

/** Episode number shown on the site for an AniList episode number. */
export function displayEpisode(
  store: Store,
  mediaId: number,
  anilistEpisode: number,
) {
  return anilistEpisode + (store.shows[mediaId]?.offset ?? 0);
}

/** Occurrences of a manual weekly schedule inside [from, to] (unix seconds). */
export function expandSchedule(s: ManualSchedule, from: number, to: number) {
  const step = s.intervalDays * 86400;
  const out: { episode: number; airingAt: number }[] = [];
  const kStart = Math.ceil((from - s.anchorAt) / step);
  for (let k = kStart; ; k++) {
    const at = s.anchorAt + k * step;
    if (at > to) break;
    const episode = s.anchorEpisode + k;
    if (episode >= 1) out.push({ episode, airingAt: at });
  }
  return out;
}
