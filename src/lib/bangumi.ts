import "server-only";
import { normName } from "./importer/parse";

/**
 * Bangumi (bgm.tv), the Chinese community anime database: a second source of show details for donghua
 * AniList doesn't list (new web series from Tencent, Youku, Bilibili and iQIYI often appear there first).
 * Public read API, no key. Bangumi asks every client to send its own User-Agent.
 *
 * Used only by the admin side: a Yunhai page is linked to a Bangumi subject once, its details are kept as a
 * snapshot on the page (see local-shows.ts) and refreshed by the daily cron, so visitors never wait on Bangumi
 * and the site keeps working when Bangumi is down.
 */

const API = "https://api.bgm.tv";
const UA = "Yunhai/1.0 (+https://yunhai-donghua.vercel.app)";
/** Bangumi subject type for animation. */
const ANIME = 2;

type InfoboxValue = string | { k?: string; v: string }[];

export type BangumiSubject = {
  id: number;
  type: number;
  /** Original name (for donghua, the Chinese title). */
  name: string;
  /** Chinese name (often the same as name for donghua). */
  name_cn: string;
  summary: string;
  date: string | null;
  /** TV, WEB, 剧场版, OVA… */
  platform: string;
  images: { large: string; common: string; medium: string; small: string; grid: string } | null;
  eps: number;
  total_episodes?: number;
  rating?: { score: number; total: number; rank: number };
  collection?: Record<string, number>;
  tags: { name: string; count: number }[];
  meta_tags?: string[];
  infobox?: { key: string; value: InfoboxValue }[];
  nsfw: boolean;
};

/** What Yunhai keeps from a Bangumi subject: a small snapshot stored on the show page. */
export type BangumiInfo = {
  id: number;
  name: string;
  nameCn: string | null;
  aliases: string[];
  cover: string | null;
  startDate: { year: number | null; month: number | null; day: number | null };
  episodes: number | null;
  /** 0–100, like AniList's averageScore (Bangumi rates out of 10). */
  score: number | null;
  /** People who have the show on a Bangumi list. */
  members: number | null;
  studios: string[];
  genres: string[];
  format: "TV" | "ONA" | "MOVIE" | "OVA" | "SPECIAL" | null;
  summary: string | null;
  fetchedAt: string;
};

export const bangumiUrl = (id: number) => `https://bgm.tv/subject/${id}`;

/** One request at a time, a little apart, and retried: Bangumi is a volunteer-run site. */
let queue: Promise<unknown> = Promise.resolve();
async function call<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T | null> {
  const run = queue.then(async () => {
    for (let attempt = 0; ; attempt++) {
      let res: Response | null = null;
      try {
        res = await fetch(`${API}${path}`, {
          method: init?.method ?? "GET",
          headers: {
            "User-Agent": UA,
            Accept: "application/json",
            ...(init?.body ? { "Content-Type": "application/json" } : {}),
          },
          body: init?.body ? JSON.stringify(init.body) : undefined,
          signal: AbortSignal.timeout(10_000),
          cache: "no-store",
        });
      } catch (e) {
        if (attempt >= 2) throw e;
      }
      if (res) {
        if (res.status === 404) return null;
        if (res.ok) {
          const data = (await res.json()) as T;
          await new Promise((r) => setTimeout(r, 300));
          return data;
        }
        if (res.status !== 429 && res.status < 500)
          throw new Error(`Bangumi answered ${res.status} for ${path}`);
        if (attempt >= 2) throw new Error(`Bangumi is busy or down (${res.status})`);
      }
      await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
    }
  });
  queue = run.catch(() => {});
  return run as Promise<T | null>;
}

/** A Bangumi subject by id, or null if there is none (or it isn't an animation). Throws if Bangumi can't be reached. */
export async function getBangumiSubject(id: number): Promise<BangumiSubject | null> {
  if (!Number.isInteger(id) || id <= 0) return null;
  const s = await call<BangumiSubject>(`/v0/subjects/${id}`);
  return s && s.type === ANIME ? s : null;
}

/** Animation subjects matching a name, best match first. Throws if Bangumi can't be reached. */
export async function searchBangumi(keyword: string, limit = 10): Promise<BangumiSubject[]> {
  const q = keyword.trim();
  if (!q) return [];
  const d = await call<{ data: BangumiSubject[] }>(`/v0/search/subjects?limit=${limit}`, {
    method: "POST",
    body: { keyword: q, sort: "match", filter: { type: [ANIME], nsfw: false } },
  });
  return (d?.data ?? []).filter((s) => s.type === ANIME && !s.nsfw);
}

const CHINESE_TAGS = new Set(["中国", "国产", "国产动画", "中国动画", "国创", "国漫", "中国大陆", "台湾"]);
const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;

/** Made in China (or Taiwan): Bangumi's own region tag, or a Chinese name with no Japanese kana. */
export function isChineseWork(s: BangumiSubject): boolean {
  if (s.meta_tags?.some((t) => CHINESE_TAGS.has(t))) return true;
  if (s.tags?.some((t) => CHINESE_TAGS.has(t.name) && t.count >= 3)) return true;
  return /\p{Script=Han}/u.test(s.name) && !KANA.test(s.name) && (!s.name_cn || s.name_cn === s.name);
}

const infoboxValues = (s: BangumiSubject, keys: string[]): string[] =>
  (s.infobox ?? [])
    .filter((i) => keys.includes(i.key))
    .flatMap((i) => (typeof i.value === "string" ? i.value.split(/[、,，/／]/) : i.value.map((x) => x.v)))
    .map((v) => v.trim())
    .filter(Boolean);

/** Bangumi tags (Chinese, user-made) → the genre names the site uses (AniList's). */
const GENRE_OF: Record<string, string> = {
  战斗: "Action",
  热血: "Action",
  动作: "Action",
  冒险: "Adventure",
  搞笑: "Comedy",
  喜剧: "Comedy",
  剧情: "Drama",
  奇幻: "Fantasy",
  玄幻: "Fantasy",
  仙侠: "Fantasy",
  修仙: "Fantasy",
  武侠: "Fantasy",
  魔幻: "Fantasy",
  悬疑: "Mystery",
  推理: "Mystery",
  恋爱: "Romance",
  爱情: "Romance",
  科幻: "Sci-Fi",
  机战: "Sci-Fi",
  日常: "Slice of Life",
  灵异: "Supernatural",
  超能力: "Supernatural",
  魔法少女: "Mahou Shoujo",
  心理: "Psychological",
};

const FORMAT_OF: Record<string, BangumiInfo["format"]> = {
  TV: "TV",
  WEB: "ONA",
  剧场版: "MOVIE",
  OVA: "OVA",
  OAD: "OVA",
};

/** The snapshot Yunhai keeps. */
export function toBangumiInfo(s: BangumiSubject): BangumiInfo {
  const [y, m, d] = (s.date ?? "").split("-").map((n) => Number(n) || null);
  const genres = [
    ...new Set(
      (s.tags ?? [])
        .filter((t) => t.count >= 3)
        .map((t) => GENRE_OF[t.name])
        .filter((g): g is string => Boolean(g)),
    ),
  ].slice(0, 5);
  const members = s.collection ? Object.values(s.collection).reduce((a, b) => a + (b || 0), 0) : null;
  const episodes = s.total_episodes || s.eps || null;
  const aliases = [
    ...new Set([s.name_cn, ...infoboxValues(s, ["别名", "中文名"])].filter((n): n is string => Boolean(n && n !== s.name))),
  ].slice(0, 8);
  return {
    id: s.id,
    name: s.name,
    nameCn: s.name_cn || null,
    aliases,
    cover: s.images?.large || s.images?.common || null,
    startDate: { year: y ?? null, month: m ?? null, day: d ?? null },
    episodes,
    score: s.rating?.score ? Math.round(s.rating.score * 10) : null,
    members: members || null,
    studios: [...new Set(infoboxValues(s, ["动画制作", "製作", "制作"]))].slice(0, 3),
    genres,
    format: FORMAT_OF[s.platform] ?? null,
    summary: s.summary?.trim() || null,
    fetchedAt: new Date().toISOString(),
  };
}

/**
 * The Bangumi subject for a donghua with this Chinese name, only when the match is clear: a Chinese work
 * whose name is exactly this one (spaces, punctuation and 第二季 vs 2 ignored). With two such subjects, the
 * one starting nearest the year hint; null if that still doesn't settle it. Throws if Bangumi can't be reached.
 */
export async function findBangumiMatch(native: string, year?: number | null): Promise<BangumiSubject | null> {
  const key = normName(native);
  if (!key) return null;
  const found = (await searchBangumi(native)).filter(
    (s) => isChineseWork(s) && [s.name, s.name_cn].some((n) => n && normName(n) === key),
  );
  if (found.length <= 1) return found[0] ?? null;
  if (!year) return null;
  const near = found
    .map((s) => ({ s, gap: Math.abs((Number(s.date?.slice(0, 4)) || 0) - year) }))
    .sort((a, b) => a.gap - b.gap);
  return near[0].gap < near[1].gap && near[0].gap <= 1 ? near[0].s : null;
}
