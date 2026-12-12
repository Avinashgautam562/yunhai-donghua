import "server-only";
import { promises as fs } from "node:fs";
import path from "node:path";
import { adminDb, sourcesAdminEnabled } from "../sources";

/**
 * What the importer has already seen: Supabase tables (import_items, import_names, import_meta),
 * or data/imports.json when no database is configured.
 */

export type ItemStatus =
  | "added" // saved as a server
  | "pending" // needs the admin's decision
  | "waiting" // an episode, but YouTube won't embed it yet (e.g. members-only first): retried next run
  | "skipped" // not a full episode
  | "rejected"; // the admin said no

export type ImportItem = {
  videoId: string;
  channelId: string;
  title: string;
  publishedAt: string | null;
  status: ItemStatus;
  reason?: string;
  name?: string; // Chinese show name from the title
  episode?: number;
  language?: string;
  mediaId?: number; // best AniList guess
  showTitle?: string;
  updatedAt: string;
};

export type ChannelRun = {
  id: string;
  seen: number;
  added: number;
  pending: number;
  waiting: number;
  skipped: number;
  error?: string;
};

/** What the daily re-check of imported servers found (see recheck.ts). */
export type RecheckSummary = {
  at: string;
  applied: boolean; // false = report only, nothing changed
  checked: number;
  switchedOff: {
    videoId: string;
    mediaId: number;
    episode: number;
    reason: string;
  }[];
  restored: { videoId: string; mediaId: number; episode: number }[];
  regionChanged: {
    videoId: string;
    mediaId: number;
    episode: number;
    note: string;
  }[];
  /** Manually added YouTube servers that look broken: reported only, never changed. */
  manualProblems: {
    videoId: string;
    mediaId: number;
    episode: number;
    reason: string;
  }[];
  error?: string;
};

export type ImportRun = {
  at: string;
  /** "Notify me" notifications sent for new episodes in this run. */
  notified?: number;
  mode: "feed" | "api";
  seen: number;
  added: number;
  pending: number;
  waiting: number;
  errors: string[];
  channels?: ChannelRun[];
  /** Titles cleared from settled uploads older than 30 days (YouTube API data limits). */
  titlesCleared?: number;
  recheck?: RecheckSummary;
  /** What started the run: the daily cron, the admin's button, or a YouTube upload alert. */
  trigger?: "cron" | "manual" | "instant";
};

export type ImportState = {
  items: Record<string, ImportItem>;
  /** Chinese show name → AniList id (or null = "not a show we list"), learned from the admin's approvals. */
  names: Record<string, number | null>;
  /** Channels whose whole back catalogue has been read with the API key. */
  fullyImported: string[];
  runs: ImportRun[];
};

/** Small admin settings kept in import_meta (no migration needed). */
export type ImportSettings = {
  /** The daily re-check switches broken imported servers off (true) or only reports them (false). */
  recheckApply: boolean;
  /** When the admin last opened /admin/import, for "new since your last visit". */
  seenAt: string | null;
  /**
   * New channels only: "<channelId>:<name key>" → site episode minus the channel's own number, learned when
   * the admin approves with "Always use this show" (e.g. iQIYI's 逆天邪神 年番 EP64 = episode 33 → -31).
   */
  episodeShift: Record<string, number>;
  /**
   * Review-only channels: "<channelId>:<name key>" → AniList id whose new episodes go live without review
   * (turned on by the admin when approving a show; numbers far from the last episode still wait for review).
   */
  autoPublish: Record<string, number>;
};

/** YouTube upload alerts (WebSub): when the hub last confirmed a subscription, and the last alert received. */
export type InstantStatus = {
  lastSubscribeAt?: string; // when subscriptions were last requested
  lastAlertAt?: string;
  lastAlert?: string; // "<channel name>: <video id> → N added"
  lastError?: string;
};

const FILE = path.join(process.cwd(), "data", "imports.json");
const EMPTY = (): ImportState => ({
  items: {},
  names: {},
  fullyImported: [],
  runs: [],
});

type ItemRow = {
  video_id: string;
  channel_id: string;
  title: string;
  published_at: string | null;
  status: ItemStatus;
  reason: string | null;
  name: string | null;
  episode: number | null;
  language: string | null;
  media_id: number | null;
  show_title: string | null;
  updated_at: string;
};

const fromRow = (r: ItemRow): ImportItem => ({
  videoId: r.video_id,
  channelId: r.channel_id,
  title: r.title,
  publishedAt: r.published_at,
  status: r.status,
  ...(r.reason ? { reason: r.reason } : {}),
  ...(r.name ? { name: r.name } : {}),
  ...(r.episode != null ? { episode: r.episode } : {}),
  ...(r.language ? { language: r.language } : {}),
  ...(r.media_id != null ? { mediaId: r.media_id } : {}),
  ...(r.show_title ? { showTitle: r.show_title } : {}),
  updatedAt: r.updated_at,
});
const toRow = (i: ImportItem): ItemRow => ({
  video_id: i.videoId,
  channel_id: i.channelId,
  title: i.title.slice(0, 500),
  published_at: i.publishedAt,
  status: i.status,
  reason: i.reason?.slice(0, 500) ?? null,
  name: i.name ?? null,
  episode: i.episode ?? null,
  language: i.language ?? null,
  media_id: i.mediaId ?? null,
  show_title: i.showTitle ?? null,
  updated_at: i.updatedAt,
});

/** Import record: Supabase tables import_items / import_names / import_meta, or data/imports.json without them. */
export async function readImports(): Promise<ImportState> {
  if (!sourcesAdminEnabled) {
    try {
      const s = JSON.parse(await fs.readFile(FILE, "utf8"));
      return { ...EMPTY(), ...s };
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return EMPTY();
      throw e;
    }
  }
  const db = adminDb();
  const items: Record<string, ImportItem> = {};
  for (let from = 0; from < 200000; from += 1000) {
    const { data, error } = await db
      .from("import_items")
      .select("*")
      .order("video_id")
      .range(from, from + 999);
    if (error) throw new Error(`import_items: ${error.message}`);
    for (const r of data as ItemRow[]) items[r.video_id] = fromRow(r);
    if (data.length < 1000) break;
  }
  const [names, meta] = await Promise.all([
    db.from("import_names").select("name_key,media_id"),
    db.from("import_meta").select("key,value"),
  ]);
  if (names.error) throw new Error(`import_names: ${names.error.message}`);
  if (meta.error) throw new Error(`import_meta: ${meta.error.message}`);
  const m = Object.fromEntries(
    (meta.data as { key: string; value: unknown }[]).map((r) => [
      r.key,
      r.value,
    ]),
  );
  return {
    items,
    names: Object.fromEntries(
      (names.data as { name_key: string; media_id: number | null }[]).map(
        (r) => [r.name_key, r.media_id],
      ),
    ),
    fullyImported: (m.fully_imported as string[]) ?? [],
    runs: (m.runs as ImportRun[]) ?? [],
  };
}

async function save(before: ImportState, after: ImportState) {
  if (!sourcesAdminEnabled) {
    await fs.mkdir(path.dirname(FILE), { recursive: true });
    const tmp = `${FILE}.${process.pid}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(after, null, 1));
    await fs.rename(tmp, FILE);
    return;
  }
  const db = adminDb();
  const changed = Object.values(after.items).filter(
    (i) => JSON.stringify(i) !== JSON.stringify(before.items[i.videoId]),
  );
  for (let i = 0; i < changed.length; i += 500) {
    const { error } = await db
      .from("import_items")
      .upsert(changed.slice(i, i + 500).map(toRow));
    if (error) throw new Error(`import_items: ${error.message}`);
  }
  const names = Object.entries(after.names).filter(
    ([k, v]) => before.names[k] !== v,
  );
  if (names.length) {
    const { error } = await db
      .from("import_names")
      .upsert(names.map(([name_key, media_id]) => ({ name_key, media_id })));
    if (error) throw new Error(`import_names: ${error.message}`);
  }
  const meta = [
    { key: "fully_imported", value: after.fullyImported },
    { key: "runs", value: after.runs },
  ].filter(
    (r) =>
      JSON.stringify(r.value) !==
      JSON.stringify(r.key === "runs" ? before.runs : before.fullyImported),
  );
  if (meta.length) {
    const { error } = await db.from("import_meta").upsert(meta);
    if (error) throw new Error(`import_meta: ${error.message}`);
  }
}

/** One import_meta value (or a key in data/imports.json without a database). */
export async function metaGet<T>(key: string): Promise<T | null> {
  if (!sourcesAdminEnabled) {
    try {
      const s = JSON.parse(await fs.readFile(FILE, "utf8"));
      return (s[`meta_${key}`] as T) ?? null;
    } catch {
      return null;
    }
  }
  const { data, error } = await adminDb()
    .from("import_meta")
    .select("value")
    .eq("key", key)
    .maybeSingle();
  if (error) throw new Error(`import_meta: ${error.message}`);
  return (data?.value as T) ?? null;
}

export async function metaSet(key: string, value: unknown) {
  if (!sourcesAdminEnabled) {
    let s: Record<string, unknown> = {};
    try {
      s = JSON.parse(await fs.readFile(FILE, "utf8"));
    } catch {}
    await fs.mkdir(path.dirname(FILE), { recursive: true });
    await fs.writeFile(
      FILE,
      JSON.stringify({ ...s, [`meta_${key}`]: value }, null, 1),
    );
    return;
  }
  const { error } = await adminDb().from("import_meta").upsert({ key, value });
  if (error) throw new Error(`import_meta: ${error.message}`);
}

export async function readSettings(): Promise<ImportSettings> {
  return {
    recheckApply: false,
    seenAt: null,
    episodeShift: {},
    autoPublish: {},
    ...((await metaGet<Partial<ImportSettings>>("settings")) ?? {}),
  };
}

export async function writeSettings(patch: Partial<ImportSettings>) {
  const next = { ...(await readSettings()), ...patch };
  await metaSet("settings", next);
  return next;
}

export const readInstant = async () =>
  (await metaGet<InstantStatus>("instant")) ?? {};
export async function writeInstant(patch: Partial<InstantStatus>) {
  const next = { ...(await readInstant()), ...patch };
  await metaSet("instant", next);
  return next;
}

/** The hub confirmed a channel's subscription (each in its own key, so confirmations arriving together don't clash). */
export const markSubscribed = (channelId: string, leaseSeconds: number) =>
  metaSet(`instant_sub_${channelId}`, {
    at: new Date().toISOString(),
    until: new Date(Date.now() + leaseSeconds * 1000).toISOString(),
  });
export async function readSubscriptions(ids: string[]) {
  const out: Record<string, { at: string; until: string } | null> = {};
  await Promise.all(
    ids.map(async (id) => {
      out[id] = await metaGet<{ at: string; until: string }>(`instant_sub_${id}`);
    }),
  );
  return out;
}

/** The latest re-check (cron or "Re-check now"), at most 50 entries per list. */
export const readLastRecheck = () => metaGet<RecheckSummary>("last_recheck");
export async function writeLastRecheck(r: RecheckSummary) {
  const small = Object.fromEntries(
    Object.entries(r).map(([k, v]) => [
      k,
      Array.isArray(v) ? v.slice(0, 50) : v,
    ]),
  ) as RecheckSummary;
  await metaSet("last_recheck", small);
  return small;
}

let queue: Promise<unknown> = Promise.resolve();
/** Read, change, write only what changed: one at a time. */
export function updateImports<T>(
  fn: (s: ImportState) => T | Promise<T>,
): Promise<T> {
  const run = queue.then(async () => {
    const before = await readImports();
    const s = structuredClone(before);
    const out = await fn(s);
    s.runs = s.runs.slice(-20);
    await save(before, s);
    return out;
  });
  queue = run.catch(() => {});
  return run;
}

// ── light reads for the admin pages (counts and short lists instead of every item) ──

const ITEM_COLS =
  "video_id,channel_id,title,published_at,status,reason,name,episode,language,media_id,show_title,updated_at";

/** How many items have this status (optionally: of one channel, or changed after `since`). */
export async function countItems(
  status: ItemStatus,
  opts: { channel?: string; since?: string | null } = {},
): Promise<number> {
  let q = adminDb().from("import_items").select("video_id", { count: "exact", head: true }).eq("status", status);
  if (opts.channel) q = q.eq("channel_id", opts.channel);
  if (opts.since) q = q.gt("updated_at", opts.since);
  const { count, error } = await q;
  if (error) throw new Error(`import_items: ${error.message}`);
  return count ?? 0;
}

/** The newest items with this status, `limit` of them from `offset` (optionally only those changed after `since`). */
export async function listItems(
  status: ItemStatus,
  limit: number,
  since?: string | null,
  offset = 0,
): Promise<ImportItem[]> {
  let q = adminDb().from("import_items").select(ITEM_COLS).eq("status", status);
  if (since) q = q.gt("updated_at", since);
  const { data, error } = await q
    .order("published_at", { ascending: false, nullsFirst: false })
    .order("video_id")
    .range(offset, offset + limit - 1);
  if (error) throw new Error(`import_items: ${error.message}`);
  return (data as ItemRow[]).map(fromRow);
}

/** Every item with this status (for the review queue, which is grouped and filtered on the page). */
export async function allItemsWith(status: ItemStatus): Promise<ImportItem[]> {
  const out: ImportItem[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await adminDb()
      .from("import_items")
      .select(ITEM_COLS)
      .eq("status", status)
      .order("video_id")
      .range(from, from + 999);
    if (error) throw new Error(`import_items: ${error.message}`);
    out.push(...(data as ItemRow[]).map(fromRow));
    if (data.length < 1000) return out;
  }
}

/** Mark these review items as added (only those still pending). Returns how many changed. */
export async function markPendingAdded(ids: string[]): Promise<number> {
  let n = 0;
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await adminDb()
      .from("import_items")
      .update({ status: "added", reason: null, updated_at: new Date().toISOString() })
      .in("video_id", ids.slice(i, i + 200))
      .eq("status", "pending")
      .select("video_id");
    if (error) throw new Error(`import_items: ${error.message}`);
    n += data.length;
  }
  return n;
}

/** The import runs log (last 20) and the channels whose back catalogue was read. */
export async function readRuns(): Promise<{ runs: ImportRun[]; fullyImported: string[] }> {
  const [runs, full] = await Promise.all([metaGet<ImportRun[]>("runs"), metaGet<string[]>("fully_imported")]);
  return { runs: runs ?? [], fullyImported: full ?? [] };
}
