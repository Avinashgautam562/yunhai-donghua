import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import type { Media, MediaDetail } from "./anilist";
import { metaGet, metaSet } from "./importer/state";
import { SOURCES_TAG } from "./sources";

/**
 * Yunhai's own show pages, for donghua AniList doesn't list yet. They behave like AniList shows
 * everywhere (getMedia / getMediaBatch answer for them), with ids from LOCAL_BASE up so they never
 * clash with AniList's. Kept in import_meta under "local_shows" (no migration needed).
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
};

const KEY = "local_shows";

/** Every Yunhai show page (moved ones included). Not cached: for admin writes. */
export async function readLocalShows(): Promise<LocalShow[]> {
  return (await metaGet<LocalShow[]>(KEY)) ?? [];
}

export async function writeLocalShows(shows: LocalShow[]) {
  await metaSet(KEY, shows);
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

export function toMedia(s: LocalShow): Media {
  return {
    id: s.id,
    title: { english: s.title || null, romaji: null, native: s.native || null },
    coverImage: { extraLarge: s.cover, large: s.cover, color: null },
    bannerImage: null,
    genres: s.genres,
    averageScore: null,
    popularity: null,
    episodes: s.episodes,
    status: s.status,
    format: "ONA",
    season: null,
    seasonYear: s.year,
    studios: { nodes: [] },
    nextAiringEpisode: null,
    description: s.description || null,
  };
}

export function toDetail(s: LocalShow): MediaDetail & { recentEpisodes: { episode: number; airingAt: number }[] } {
  return {
    ...toMedia(s),
    startDate: { year: s.year, month: null, day: null },
    duration: null,
    source: null,
    trailer: null,
    externalLinks: [],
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
