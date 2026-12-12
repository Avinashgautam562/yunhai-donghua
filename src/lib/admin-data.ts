import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { getMediaBatch, type Media } from "./anilist";
import { availability, type Availability } from "./providers";
import { adminDb, sourcesAdminEnabled, SOURCES_TAG, type SourceRow } from "./sources";
import { MODEL_TAG } from "./model/read";

/**
 * Data for the admin panel. Read with the secret key (bypasses Row Level Security), so it must only
 * ever be called after requireAdmin(). Nothing here is cached: admin pages always show live numbers.
 */

export const adminDataEnabled = sourcesAdminEnabled;

/**
 * Reads every row of a table in pages of 1000 (Supabase's per-request cap). The first request also counts the
 * rows; the other pages are then fetched a few at a time in parallel instead of one after another. `order` (one
 * or more comma-separated columns that together identify a row) keeps the pages from overlapping.
 */
async function readAll<T>(
  table: string,
  columns: string,
  order?: string,
  max = 100_000,
): Promise<T[]> {
  const page = (from: number, count = false) => {
    let q = adminDb()
      .from(table)
      .select(columns, count ? { count: "exact" } : undefined);
    for (const col of order?.split(",") ?? []) q = q.order(col.trim());
    return q.range(from, from + 999);
  };
  const fail = (error: { code?: string; message: string }) =>
    new Error(
      error.code === "42501"
        ? `The secret key can't read ${table} yet. Run supabase/migrations/0003_admin_read.sql in Supabase → SQL Editor.`
        : `${table}: ${error.message}`,
    );
  const first = await page(0, true);
  if (first.error) throw fail(first.error);
  const out = [...((first.data ?? []) as T[])];
  const total = Math.min(first.count ?? out.length, max);
  const starts: number[] = [];
  for (let from = 1000; from < total; from += 1000) starts.push(from);
  const rest = await mapLimit(starts, 6, async (from) => {
    const { data, error } = await page(from);
    if (error) throw fail(error);
    return (data ?? []) as T[];
  });
  for (const part of rest) out.push(...part);
  return out;
}

/** A select query on any table, for adding filters to. */
type Query = ReturnType<ReturnType<ReturnType<typeof adminDb>["from"]>["select"]>;

/** How many rows match: a count only, no rows sent. `filter` adds the conditions. */
export async function countRows(
  table: string,
  filter: (q: Query) => Query = (q) => q,
): Promise<number> {
  const { count, error } = await filter(
    adminDb().from(table).select("*", { count: "exact", head: true }),
  );
  if (error) throw new Error(`${table}: ${error.message}`);
  return count ?? 0;
}

/** Runs fn over items with at most `limit` in flight (so link checks don't hammer providers). */
export async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}

/** Media by id, for any number of ids. */
export async function getMediaMany(ids: number[]): Promise<Map<number, Media>> {
  const list = await getMediaBatch(ids).catch(() => [] as Media[]);
  return new Map(list.map((m) => [m.id, m]));
}

// ── users ───────────────────────────────────────────────────────────────────

export type AdminUser = {
  id: string;
  email: string | null;
  name: string | null;
  provider: string;
  createdAt: string;
  lastSignInAt: string | null;
  blocked: boolean;
};

type AuthUser = {
  id: string;
  email?: string;
  created_at: string;
  last_sign_in_at?: string | null;
  banned_until?: string | null;
  app_metadata?: { provider?: string; providers?: string[] };
  user_metadata?: Record<string, unknown>;
};

function toAdminUser(u: AuthUser): AdminUser {
  const meta = u.user_metadata ?? {};
  const str = (k: string) =>
    typeof meta[k] === "string" && meta[k] ? (meta[k] as string) : null;
  return {
    id: u.id,
    email: u.email ?? null,
    name: str("yunhai_name") ?? str("full_name") ?? str("name"),
    provider:
      u.app_metadata?.providers?.join(", ") ??
      u.app_metadata?.provider ??
      "email",
    createdAt: u.created_at,
    lastSignInAt: u.last_sign_in_at ?? null,
    blocked: Boolean(
      u.banned_until && new Date(u.banned_until).getTime() > Date.now(),
    ),
  };
}

export async function listUsers(): Promise<AdminUser[]> {
  const out: AdminUser[] = [];
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await adminDb().auth.admin.listUsers({
      page,
      perPage: 1000,
    });
    if (error) throw new Error(`users: ${error.message}`);
    out.push(...(data.users as AuthUser[]).map(toAdminUser));
    if (data.users.length < 1000) break;
  }
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function getUser(id: string): Promise<AdminUser | null> {
  const { data, error } = await adminDb().auth.admin.getUserById(id);
  if (error || !data.user) return null;
  return toAdminUser(data.user as AuthUser);
}

export type BookmarkRow = {
  user_id: string;
  media_id: number;
  title: string;
  cover: string | null;
  created_at: string;
};
export type HistoryRow = {
  user_id: string;
  media_id: number;
  title: string;
  cover: string | null;
  last_episode: number | null;
  updated_at: string;
};

export const allBookmarks = () =>
  readAll<BookmarkRow>("bookmarks", "user_id,media_id,title,cover,created_at", "user_id,media_id");
export const allHistory = () =>
  readAll<HistoryRow>(
    "watch_history",
    "user_id,media_id,title,cover,last_episode,updated_at",
    "user_id,media_id",
  );

/** Just the owner of every bookmark or history row, for per-user counts. */
export const ownersOf = (table: "bookmarks" | "watch_history") =>
  readAll<{ user_id: string }>(table, "user_id", "user_id,media_id");

export async function userLists(userId: string) {
  const db = adminDb();
  const [b, h] = await Promise.all([
    db
      .from("bookmarks")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(500),
    db
      .from("watch_history")
      .select("*")
      .eq("user_id", userId)
      .order("updated_at", { ascending: false })
      .limit(500),
  ]);
  return {
    bookmarks: (b.data ?? []) as BookmarkRow[],
    history: (h.data ?? []) as HistoryRow[],
  };
}

// ── servers ─────────────────────────────────────────────────────────────────

export const allSources = () => readAll<SourceRow>("episode_sources", "*", "id");

/** The few columns the overview, coverage and import pages need from every video row. */
export type SlimSource = Pick<
  SourceRow,
  "id" | "media_id" | "episode" | "provider" | "label" | "is_active" | "is_default" | "off_reason" | "created_at"
>;

/**
 * Every video row, slim (about a tenth of the full rows), kept until a server is added, changed or removed
 * (SOURCES_TAG is cleared by every such write), so admin pages don't read 10,000+ rows on each visit.
 */
export async function slimSources(): Promise<SlimSource[]> {
  "use cache";
  cacheTag(SOURCES_TAG);
  cacheLife("hours");
  return readAll<SlimSource>(
    "episode_sources",
    "id,media_id,episode,provider,label,is_active,is_default,off_reason,created_at",
    "id",
  );
}

export type PageName = { name: string; cover: string | null };

/**
 * Names and posters for page ids (AniList ids or Yunhai's own 9000001+), from our own shows tables: no AniList
 * call. "A Record of Mortal's Journey · 燕家堡之战" for an arc, "… · Season 2" for a later season.
 */
export async function pageNames(ids: number[]): Promise<Map<number, PageName>> {
  "use cache";
  cacheTag(MODEL_TAG, SOURCES_TAG);
  cacheLife("hours");
  type Row = {
    anilist_id: number | null;
    local_id: number | null;
    kind: string;
    number: number | null;
    title: string | null;
    shows: { title_en: string | null; title_zh: string; poster_url: string | null } | null;
  };
  const want = [...new Set(ids)].filter((n) => Number.isInteger(n) && n > 0);
  const out = new Map<number, PageName>();
  const chunks = Array.from({ length: Math.ceil(want.length / 150) }, (_, i) => want.slice(i * 150, i * 150 + 150));
  const parts = await mapLimit(chunks, 4, async (part) => {
    const list = part.join(",");
    const { data, error } = await adminDb()
      .from("seasons")
      .select("anilist_id,local_id,kind,number,title,shows(title_en,title_zh,poster_url)")
      .or(`anilist_id.in.(${list}),local_id.in.(${list})`);
    if (error) throw new Error(`seasons: ${error.message}`);
    return data as unknown as Row[];
  });
  for (const r of parts.flat()) {
    const show = r.shows?.title_en || r.shows?.title_zh || r.title || "";
    const zhRoot = r.shows?.title_zh ?? "";
    const part =
      r.kind === "season"
        ? r.number && r.number > 1
          ? `Season ${r.number}`
          : ""
        : // the arc's own name: the show's Chinese name and any joining 之/·/: left after it are dropped
          (r.title ?? "").replace(zhRoot, "").replace(/^[\s之·・:：\-–—]+/u, "").trim() || r.kind;
    const name = part ? `${show} · ${part}` : show;
    const id = r.anilist_id ?? r.local_id;
    if (id) out.set(id, { name, cover: r.shows?.poster_url ?? null });
  }
  return out;
}

export type CheckedSource = SourceRow & { status: Availability };

/** Every source with its link status (cached hourly per link; "Re-check all links" clears that). */
export async function checkSources(
  rows: SourceRow[],
): Promise<CheckedSource[]> {
  const status = await mapLimit(rows, 8, (r) =>
    availability(r.provider, r.video_id, r.embed_url),
  );
  return rows.map((r, i) => ({ ...r, status: status[i] }));
}

// ── helpers for pages ───────────────────────────────────────────────────────

/** [1,2,3,5,7,8] → "1–3, 5, 7–8" */
export function ranges(nums: number[], maxParts = 8): string {
  const sorted = [...new Set(nums)].sort((a, b) => a - b);
  const parts: string[] = [];
  for (let i = 0; i < sorted.length;) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++;
    parts.push(i === j ? `${sorted[i]}` : `${sorted[i]}–${sorted[j]}`);
    i = j + 1;
  }
  return parts.length > maxParts
    ? `${parts.slice(0, maxParts).join(", ")} … +${parts.length - maxParts} more`
    : parts.join(", ");
}

export const DAY = 86400_000;
export const daysAgo = (iso: string | null) =>
  iso ? (Date.now() - new Date(iso).getTime()) / DAY : Infinity;

export function shortDate(iso: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function relative(iso: string | null) {
  const d = daysAgo(iso);
  if (d === Infinity) return "never";
  if (d < 1 / 24) return "just now";
  if (d < 1) return `${Math.floor(d * 24)}h ago`;
  if (d < 30) return `${Math.floor(d)}d ago`;
  return shortDate(iso);
}
