import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import type { Media, MediaDetail } from "./anilist";
import { bangumiUrl, type BangumiInfo } from "./bangumi";
import { adminDb, SOURCES_TAG, sourcesAdminEnabled } from "./sources";

/**
 * Yunhai's own show pages, for donghua AniList doesn't list yet. They behave like AniList shows
 * everywhere (getMedia / getMediaBatch answer for them), with ids from LOCAL_BASE up so they never
 * clash with AniList's. Each page is stored on its own season row (seasons.local_id + local_page, migration
 * 0010); import_meta.local_shows is the frozen copy from before the move.
 * When AniList adds the show later, "move to AniList" moves the episodes and leaves movedTo behind,
 * so old links redirect.
 */

export const LOCAL_BASE = 9_000_000;
export const isLocalId = (id: number) => id > LOCAL_BASE && id < LOCAL_BASE + 1_000_000;

export type LocalShow = {
  id: number;
  /** English title (what the site shows). */
  title: string;
  /** Chinese title. */
  native: string;
  /** Other names people search for (pinyin, the channel's group name). */
  synonyms: string[];
  description: string;
  cover: string | null;
  genres: string[];
  status: "RELEASING" | "FINISHED";
  /** Planned episode count, if the channel says (e.g. "★集数：40集"). */
  episodes: number | null;
  year: number | null;
  /** The channel and show name its uploads come in under. */
  channelId: string;
  name: string;
  createdAt: string;
  /** Moved to this AniList id: the page redirects there. */
  movedTo?: number;
  /**
   * Details from Bangumi (bgm.tv), when the page is linked to a Bangumi subject: a snapshot taken when it was
   * linked and refreshed daily. They fill what the fields above leave blank; the admin's own entries win.
   */
  bangumi?: BangumiInfo | null;
  /** Last automatic look for a Bangumi match (weekly while there is none). */
  bangumiCheckedAt?: string;
};

// ── storage: the page's own season row (seasons.local_id / local_page, Bangumi in bangumi_*; migration 0010) ──

type SeasonRow = {
  id: number;
  show_id: number;
  local_id: number;
  local_page: Omit<LocalShow, "id" | "bangumi">;
  bangumi_id: number | null;
  bangumi_info: BangumiInfo | null;
  bangumi_auto: boolean;
};
const SEASON_COLS = "id, show_id, local_id, local_page, bangumi_id, bangumi_info, bangumi_auto";

/** A page as its season row stores it. `bangumi: null` (an admin unlinked it) turns automatic linking off. */
function rowOf(s: LocalShow) {
  const page: Partial<LocalShow> = { ...s };
  delete page.id;
  delete page.bangumi;
  const bangumi = s.bangumi;
  return {
    local_page: page,
    bangumi_id: bangumi?.id ?? null,
    bangumi_info: bangumi ?? null,
    bangumi_auto: bangumi !== null,
  };
}

function fromRow(r: SeasonRow): LocalShow {
  const bangumi = r.bangumi_info ?? (r.bangumi_auto ? undefined : null);
  return { ...r.local_page, id: r.local_id, ...(bangumi !== undefined ? { bangumi } : {}) };
}

/** JSON with sorted keys, to tell whether a page changed. */
const stable = (v: unknown): string =>
  JSON.stringify(v, (_, x) =>
    x && typeof x === "object" && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b)))
      : x,
  );

async function readRows(): Promise<SeasonRow[]> {
  if (!sourcesAdminEnabled) return [];
  const { data, error } = await adminDb().from("seasons").select(SEASON_COLS).not("local_id", "is", null).order("local_id");
  if (error) throw new Error(`seasons: ${error.message}`);
  return data as SeasonRow[];
}

/** Every Yunhai show page (moved ones included). Not cached: for admin writes. */
export async function readLocalShows(): Promise<LocalShow[]> {
  return (await readRows()).map(fromRow);
}

/**
 * Save the list of pages: changed pages update their season row, a new page gets its own show, season,
 * names and old-page redirect (so its videos link to it at once), and a page left out of the list is removed.
 */
export async function writeLocalShows(shows: LocalShow[]) {
  const db = adminDb();
  const rows = new Map((await readRows()).map((r) => [r.local_id, r]));
  for (const s of shows) {
    const row = rows.get(s.id);
    if (!row) {
      await createPage(s);
      continue;
    }
    rows.delete(s.id);
    const next = rowOf(s);
    if (stable(next) === stable(rowOf(fromRow(row)))) continue;
    const { error } = await db
      .from("seasons")
      .update({ ...next, updated_at: new Date().toISOString() })
      .eq("id", row.id);
    if (error) throw new Error(`seasons: ${error.message}`);
  }
  for (const row of rows.values()) await removePage(row);
}

/** A new page: its show (from the same rules the step 2 backfill used), season, names and redirect. */
async function createPage(s: LocalShow) {
  const db = adminDb();
  const { proposeLocal, slugify } = await import("./model/propose");
  const p = proposeLocal(s, {});
  const x = p.seasons[0];

  // a free slug: the proposal's, else with -2, -3…
  const base = slugify(p.slug) || `show-${s.id}`;
  const { data: taken, error: e0 } = await db.from("shows").select("slug").like("slug", `${base}%`);
  if (e0) throw new Error(`shows: ${e0.message}`);
  const { data: old, error: e1 } = await db.from("slug_redirects").select("old_slug").like("old_slug", `${base}%`);
  if (e1) throw new Error(`slug_redirects: ${e1.message}`);
  const used = new Set([...taken.map((r) => r.slug), ...old.map((r) => r.old_slug)]);
  let slug = base.slice(0, 76);
  for (let n = 2; used.has(slug); n++) slug = `${base.slice(0, 76)}-${n}`;

  const https = (u: string | null) => (u && /^https:\/\//.test(u) && u.length <= 1000 ? u : null);
  const { data: show, error: e2 } = await db
    .from("shows")
    .insert({
      slug,
      title_en: p.titleEn?.slice(0, 300) ?? null,
      title_zh: (p.titleZh || s.name || slug).slice(0, 300),
      synopsis: p.synopsis?.slice(0, 10000) ?? null,
      poster_url: https(p.posterUrl),
      banner_url: https(p.bannerUrl),
      status: p.status,
    })
    .select("id")
    .single();
  if (e2) throw new Error(`shows: ${e2.message}`);
  try {
    const { data: season, error: e3 } = await db
      .from("seasons")
      .insert({
        show_id: show.id,
        kind: "season",
        number: 1,
        sort_order: 1,
        title: x.title?.slice(0, 300) ?? null,
        starts_on: x.startsOn,
        episode_count: x.episodeCount && x.episodeCount > 0 ? x.episodeCount : null,
        local_id: s.id,
        ...rowOf(s),
      })
      .select("id")
      .single();
    if (e3) throw new Error(`seasons: ${e3.message}`);
    const { error: e4 } = await db.from("show_redirects").insert({ from_anilist_id: s.id, season_id: season.id });
    if (e4) throw new Error(`show_redirects: ${e4.message}`);
    if (p.aliases.length) {
      const { error: e5 } = await db
        .from("show_aliases")
        .insert(p.aliases.map((a) => ({ show_id: show.id, alias: a.alias.slice(0, 300), kind: a.kind })));
      if (e5) throw new Error(`show_aliases: ${e5.message}`);
    }
  } catch (e) {
    await db.from("shows").delete().eq("id", show.id); // the season, names and redirect go with it
    throw e;
  }
}

/** A page taken away again (nothing went on it): its show, when the page is all the show has; else its season. */
async function removePage(row: SeasonRow) {
  const db = adminDb();
  const { count, error } = await db.from("seasons").select("id", { count: "exact", head: true }).eq("show_id", row.show_id);
  if (error) throw new Error(`seasons: ${error.message}`);
  const { error: e } =
    count === 1
      ? await db.from("shows").delete().eq("id", row.show_id)
      : await db.from("seasons").delete().eq("id", row.id);
  if (e) throw new Error(`${count === 1 ? "shows" : "seasons"}: ${e.message}`);
}

export async function getLocalShows(): Promise<LocalShow[]> {
  "use cache";
  cacheTag(SOURCES_TAG);
  cacheLife("hours");
  try {
    return await readLocalShows();
  } catch (e) {
    console.error("[local-shows]", e);
    return [];
  }
}

const isYouTubeThumb = (url: string | null) => Boolean(url && /^https:\/\/(img\.youtube\.com|i\.ytimg\.com)\//.test(url));

/**
 * Cover and banner: an admin-set cover wins. A YouTube thumbnail (made automatically, landscape) gives way to
 * Bangumi's portrait poster and becomes the banner instead.
 */
function artOf(s: LocalShow): { cover: string | null; banner: string | null } {
  const poster = s.bangumi?.cover ?? null;
  if (poster && (!s.cover || isYouTubeThumb(s.cover))) return { cover: poster, banner: s.cover };
  return { cover: s.cover ?? poster, banner: null };
}

/** Every name the show goes by, for search: the admin's, then Bangumi's. */
export function namesOf(s: LocalShow): string[] {
  const b = s.bangumi;
  return [...new Set([...s.synonyms, ...(b ? [b.name, ...b.aliases] : [])].filter(Boolean))];
}

export function toMedia(s: LocalShow): Media {
  const b = s.bangumi ?? null;
  const { cover, banner } = artOf(s);
  return {
    id: s.id,
    title: { english: s.title || null, romaji: null, native: s.native || b?.name || null },
    coverImage: { extraLarge: cover, large: cover, color: null },
    bannerImage: banner,
    genres: s.genres.length ? s.genres : (b?.genres ?? []),
    averageScore: b?.score ?? null,
    popularity: b?.members ?? null,
    episodes: s.episodes ?? b?.episodes ?? null,
    status: s.status,
    format: b?.format ?? "ONA",
    season: null,
    seasonYear: b?.startDate.year ?? s.year,
    studios: { nodes: (b?.studios ?? []).map((name) => ({ name })) },
    nextAiringEpisode: null,
    description: s.description || b?.summary || null,
  };
}

export function toDetail(s: LocalShow): MediaDetail & { recentEpisodes: { episode: number; airingAt: number }[] } {
  const b = s.bangumi ?? null;
  return {
    ...toMedia(s),
    startDate: b?.startDate.year ? b.startDate : { year: s.year, month: null, day: null },
    duration: null,
    source: null,
    trailer: null,
    externalLinks: b
      ? [{ url: bangumiUrl(b.id), site: "Bangumi", type: "INFO", language: null, color: null }]
      : [],
    characters: { edges: [] },
    recommendations: { nodes: [] },
    recentEpisodes: [],
  };
}

/** The live (not moved) Yunhai show with this id. */
export async function getLocalShow(id: number): Promise<LocalShow | null> {
  return (await getLocalShows()).find((s) => s.id === id && !s.movedTo) ?? null;
}

/** Where a moved Yunhai page went, for redirects. */
export async function movedTarget(id: number): Promise<number | null> {
  return (await getLocalShows()).find((s) => s.id === id)?.movedTo ?? null;
}

// ── making a page from a show's uploads ──

const JUNK =
  /https?:\/\/|^[→▶►©#]|subscribe|订阅|会员|membership|下载|download|merch|关注|更新时间|立即观看|集数|^\d{1,2}:\d{2}/i;

/** A synopsis from a YouTube description: the "Synopsis" part if there is one, else the story lines. */
export function synopsisFrom(description: string): { text: string; episodes: number | null } {
  const episodes = Number(description.match(/集数[:：]\s*(\d+)\s*集/)?.[1]) || null;
  const en = description.match(/Synopsis\s*\n([\s\S]+?)(?:\n\s*\n|$)/i)?.[1];
  const lines = (en ?? description)
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !JUNK.test(l))
    .map((l) => l.replace(/^【[^】]*】\s*/, "").trim())
    .filter((l) => l.length > 20 && l !== "简介");
  return { text: lines.join("\n\n").slice(0, 1200), episodes };
}
