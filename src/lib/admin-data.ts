import "server-only";
import { getMediaBatch, type Media } from "./anilist";
import { availability, type Availability } from "./providers";
import { adminDb, sourcesAdminEnabled, type SourceRow } from "./sources";

/**
 * Data for the admin panel. Read with the secret key (bypasses Row Level Security), so it must only
 * ever be called after requireAdmin(). Nothing here is cached: admin pages always show live numbers.
 */

export const adminDataEnabled = sourcesAdminEnabled;

/** Reads every row of a query in pages of 1000 (Supabase's per-request cap). */
async function readAll<T>(
  table: string,
  columns: string,
  max = 50000,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < max; from += 1000) {
    const { data, error } = await adminDb()
      .from(table)
      .select(columns)
      .range(from, from + 999);
    if (error)
      throw new Error(
        error.code === "42501"
          ? `The secret key can't read ${table} yet. Run supabase/migrations/0003_admin_read.sql in Supabase → SQL Editor.`
          : `${table}: ${error.message}`,
      );
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < 1000) break;
  }
  return out;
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
  readAll<BookmarkRow>("bookmarks", "user_id,media_id,title,cover,created_at");
export const allHistory = () =>
  readAll<HistoryRow>(
    "watch_history",
    "user_id,media_id,title,cover,last_episode,updated_at",
  );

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

export const allSources = () => readAll<SourceRow>("episode_sources", "*");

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
