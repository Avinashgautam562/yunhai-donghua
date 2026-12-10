import type { TitleParser } from "./parse";

/**
 * Official YouTube channels that publish full donghua episodes themselves.
 * Only add channels run by the studio/platform that owns the shows (checked by hand).
 */
export type ImportChannel = {
  id: string; // YouTube channel id (UC…)
  name: string;
  /** Short label shown as the server name on episode pages (max 40 characters). */
  label: string;
  handle: string;
  /** How this channel writes its titles (see parse.ts). */
  parser: TitleParser;
  /**
   * Review-only: confident matches wait on /admin/import ("would add as …") instead of going live.
   * New channels start like this; remove the flag once their matches look right.
   */
  reviewOnly?: boolean;
  /**
   * Written once into the new server's sort_order. When an episode has servers from two channels and the
   * admin hasn't picked a default, the lower number is listed (and played) first. Never changes existing rows.
   */
  priority: number;
  /** Full-episode length limits for this channel, in minutes (defaults in EPISODE_LENGTH). */
  length?: { min?: number; max?: number };
  /** Language label when the title doesn't say. */
  language?: string;
};

export const IMPORT_CHANNELS: ImportChannel[] = [
  {
    id: "UCcYw1UUwxjIMYfvmdQrcyUA",
    name: "YOUKU ANIMATION (优酷动漫)",
    label: "Youku official",
    handle: "@YoukuAnimation",
    parser: "default",
    priority: 0,
  },
  {
    id: "UCQFyMGc6h30NMCd6HCk0ZPA",
    name: "Made By Bilibili",
    label: "Bilibili official",
    handle: "@MadeByBilibili",
    parser: "default",
    priority: 0,
  },
  {
    id: "UCdpiId0eJGnnIvfhpbJIM1w",
    name: "Tencent Video Animation (腾讯视频 - 动漫)",
    label: "Tencent official",
    handle: "@tencentvideoanimation",
    parser: "tencent",
    reviewOnly: true,
    priority: 0,
  },
  {
    id: "UCVQvZ-qsSF2UWzFhmCv079A",
    name: "iQIYI Anime Asia",
    label: "iQIYI Asia (EN)",
    handle: "channel/UCVQvZ-qsSF2UWzFhmCv079A",
    parser: "iqiyiAsia",
    reviewOnly: true,
    priority: 0,
  },
  {
    // Chinese channel: its "限时免费" (free for a limited time) uploads are often made private later,
    // so when iQIYI Anime Asia has the same episode, that copy is listed first.
    id: "UCQe8YEJaNoqWQCiw0p6XjXg",
    name: "iQIYI Animation (爱奇艺国漫)",
    label: "iQIYI official",
    handle: "channel/UCQe8YEJaNoqWQCiw0p6XjXg",
    parser: "iqiyi",
    reviewOnly: true,
    priority: 10,
  },
];

/**
 * When is a video a full episode, by length (minutes)?
 * - shorter than `min`: never (trailers, previews, Shorts)
 * - compared with the show's usual episode length on AniList: under `lowFactor`× or over `highFactor`× goes to review
 * - no length on AniList: over `maxNoInfo` goes to review
 * Nothing that names one episode is skipped for being long: it goes to review instead.
 */
export const EPISODE_LENGTH = {
  min: 3,
  lowFactor: 0.5,
  highFactor: 2.5,
  maxNoInfo: 45,
};

/** Per-show exceptions by AniList id, e.g. a show with 5-minute episodes: { 123456: { min: 4, max: 8 } }. */
export const LENGTH_EXCEPTIONS: Record<number, { min?: number; max?: number }> =
  {};
