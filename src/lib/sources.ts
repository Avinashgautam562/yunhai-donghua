import "server-only";
import { createClient as createSupabase } from "@supabase/supabase-js";
import { cacheLife, cacheTag } from "next/cache";
import { availability } from "./providers";
import { dailymotionEmbed } from "./providers/meta";
import {
  PROVIDER_META,
  type PlayableSource,
  type ProviderId,
} from "./providers/meta";

/**
 * Episode video sources, stored in Supabase (table episode_sources).
 * - Viewers: read with the publishable key, so Row Level Security only shows ACTIVE sources. Cached; admin edits
 *   call updateTag(SOURCES_TAG).
 * - Admin panel: reads and writes with the secret key (server only, never sent to the browser).
 */

export const SOURCES_TAG = "sources";

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const PUBLIC_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const SECRET_KEY =
  process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;

export const sourcesEnabled = Boolean(URL && PUBLIC_KEY);
export const sourcesAdminEnabled = Boolean(URL && SECRET_KEY);

const noSession = {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
  },
};
/** The public key: sees only what visitors may see (active servers, published shows). */
export const publicDb = () => createSupabase(URL!, PUBLIC_KEY!, noSession);
export const adminDb = () => {
  if (!sourcesAdminEnabled) throw new Error("SUPABASE_SECRET_KEY is not set");
  return createSupabase(URL!, SECRET_KEY!, noSession);
};

export type SourceRow = {
  id: string;
  media_id: number;
  episode: number;
  provider: ProviderId;
  video_id: string;
  embed_url: string;
  label: string | null;
  language: string;
  quality: string | null;
  is_active: boolean;
  is_default: boolean;
  sort_order: number;
  title: string | null;
  uploader: string | null;
  uploader_url: string | null;
  thumbnail: string | null;
  created_at: string;
  // migration 0005: what YouTube reported at the last check (null before the first check)
  made_for_kids?: boolean | null;
  region_allowed?: string[] | null;
  region_blocked?: string[] | null;
  checked_at?: string | null;
  /** Set only when the daily re-check switched the server off (an admin switch-off leaves it empty). */
  off_reason?: string | null;
};

export type EpisodeSummary = {
  episode: number;
  servers: number;
  thumbnail: string | null;
};
const ORDER = (a: SourceRow, b: SourceRow) =>
  Number(b.is_default) - Number(a.is_default) ||
  a.sort_order - b.sort_order ||
  a.created_at.localeCompare(b.created_at);

/** Which episodes have at least one active source, per show. Used for "▶" badges and episode lists. */
export async function getSourceIndex(): Promise<
  Record<number, EpisodeSummary[]>
> {
  "use cache";
  cacheTag(SOURCES_TAG);
  cacheLife("hours");
  if (!sourcesEnabled) return {};
  const rows: Pick<
    SourceRow,
    | "media_id"
    | "episode"
    | "thumbnail"
    | "is_default"
    | "sort_order"
    | "created_at"
  >[] = [];
  for (let from = 0; from < 20000; from += 1000) {
    const { data, error } = await publicDb()
      .from("episode_sources")
      .select("media_id,episode,thumbnail,is_default,sort_order,created_at")
      .order("media_id")
      .order("episode")
      .range(from, from + 999);
    if (error) {
      console.error("[sources] index:", error.message);
      return {};
    }
    rows.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  const out: Record<number, Map<number, EpisodeSummary>> = {};
  for (const r of rows) {
    const eps = (out[r.media_id] ??= new Map());
    const cur = eps.get(r.episode);
    if (cur) {
      cur.servers++;
      if (!cur.thumbnail || r.is_default)
        cur.thumbnail = r.thumbnail ?? cur.thumbnail;
    } else
      eps.set(r.episode, {
        episode: r.episode,
        servers: 1,
        thumbnail: r.thumbnail,
      });
  }
  return Object.fromEntries(
    Object.entries(out).map(([id, m]) => [
      id,
      [...m.values()].sort((a, b) => a.episode - b.episode),
    ]),
  );
}

/** Active servers for one episode, default first, each with a fresh-ish availability check. */
export async function getEpisodeSources(
  mediaId: number,
  episode: number,
): Promise<PlayableSource[]> {
  "use cache";
  cacheTag(SOURCES_TAG);
  cacheLife("hours");
  if (!sourcesEnabled) return [];
  const { data, error } = await publicDb()
    .from("episode_sources")
    .select("*")
    .eq("media_id", mediaId)
    .eq("episode", episode);
  if (error) {
    console.error("[sources] episode:", error.message);
    return [];
  }
  const rows = ((data ?? []) as SourceRow[]).sort(ORDER);
  const status = await Promise.all(
    rows.map((r) => availability(r.provider, r.video_id, r.embed_url)),
  );
  let n = 0;
  return rows.map((r, i) => ({
    id: r.id,
    provider: r.provider,
    // built here, so servers saved before the player ID existed use it too
    embedUrl:
      r.provider === "dailymotion" ? dailymotionEmbed(r.video_id) : r.embed_url,
    label: r.label || `Server ${++n}`,
    language: r.language,
    quality: r.quality,
    uploader: r.uploader,
    uploaderUrl: r.uploader_url,
    isDefault: r.is_default,
    status: status[i],
  }));
}

/** The newest episode on Yunhai of each show, and when it arrived. For the header bell. */
export async function getLatestEpisodes(
  mediaIds: number[],
): Promise<Record<number, { episode: number; addedAt: string }>> {
  "use cache";
  cacheTag(SOURCES_TAG);
  cacheLife("hours");
  if (!sourcesEnabled || !mediaIds.length) return {};
  const index = await getSourceIndex();
  const pairs = mediaIds
    .map((id) => [id, index[id]?.at(-1)?.episode] as const)
    .filter((p): p is readonly [number, number] => p[1] !== undefined);
  if (!pairs.length) return {};
  const { data, error } = await publicDb()
    .from("episode_sources")
    .select("media_id,episode,created_at")
    .or(pairs.map(([id, ep]) => `and(media_id.eq.${id},episode.eq.${ep})`).join(","));
  if (error) {
    console.error("[sources] latest:", error.message);
    return {};
  }
  const out: Record<number, { episode: number; addedAt: string }> = {};
  for (const r of data ?? []) {
    const cur = out[r.media_id];
    // the first upload of that episode is when it arrived
    if (!cur || r.created_at < cur.addedAt)
      out[r.media_id] = { episode: r.episode, addedAt: r.created_at };
  }
  return out;
}

/** When each episode first became playable here: the earliest server row of that episode. */
export async function getArrivals(
  pairs: [mediaId: number, episode: number][],
): Promise<Record<string, string>> {
  "use cache";
  cacheTag(SOURCES_TAG);
  cacheLife("hours");
  if (!sourcesEnabled || !pairs.length) return {};
  const { data, error } = await publicDb()
    .from("episode_sources")
    .select("media_id,episode,created_at")
    .or(pairs.map(([id, ep]) => `and(media_id.eq.${id},episode.eq.${ep})`).join(","));
  if (error) {
    console.error("[sources] arrivals:", error.message);
    return {};
  }
  const out: Record<string, string> = {};
  for (const r of data ?? []) {
    const k = `${r.media_id}:${r.episode}`;
    if (!out[k] || r.created_at < out[k]) out[k] = r.created_at;
  }
  return out;
}

/** Admin: every source of a show, including switched-off ones. Not cached. */
export async function getAdminSources(mediaId: number) {
  if (!sourcesAdminEnabled) return [];
  const { data, error } = await adminDb()
    .from("episode_sources")
    .select("*")
    .eq("media_id", mediaId);
  if (error) throw new Error(error.message);
  return ((data ?? []) as SourceRow[]).sort(
    (a, b) => b.episode - a.episode || ORDER(a, b),
  );
}

/** Admin dashboard: number of sources per show. */
export async function getAdminSourceCounts(): Promise<Record<number, number>> {
  if (!sourcesAdminEnabled) return {};
  const { data } = await adminDb()
    .from("episode_sources")
    .select("media_id")
    .limit(20000);
  const out: Record<number, number> = {};
  for (const r of data ?? [])
    out[r.media_id as number] = (out[r.media_id as number] ?? 0) + 1;
  return out;
}

export const providerName = (p: ProviderId) => PROVIDER_META[p].name;
