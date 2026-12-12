/** Reading official upload titles: is it a full episode, of which show, which number? Pure functions. */

export type ParsedTitle =
  | {
      kind: "episode";
      name: string;
      english: string | null;
      episode: number;
      language: string;
    }
  | { kind: "skip"; reason: string };

// trailers, highlights, Shorts, behind-the-scenes, compilations, music…
const NOT_EPISODE =
  /预告|花絮|看点|精彩|片段|应援|特辑|配音|合集|幕后|主题曲|片头|片尾|名场面|混剪|trailer|preview|highlight|teaser|recap|compilation|#shorts|\bshorts\b|\b(pv|op|ed|mv|clip|cut)\b|\bfull\b|EP\s?\d+\s?[-~–—]{1,2}\s?(?:EP\s?)?\d+|第\s*\d+\s*[-~–—]{1,2}\s*\d+\s*[话話集]/i;

const EPISODE = [
  /第\s*(\d{1,4})\s*[话話集]/,
  /\bEP\.?\s*(\d{1,4})\b/i,
  /\bEpisode\s*(\d{1,4})\b/i,
];

const HAN = /\p{Script=Han}/u;

/** English name from 【中文 English】, if the title has one. */
export function englishName(title: string): string | null {
  const bracket = title.match(/【([^】]{1,80})】/)?.[1];
  const en = bracket?.replace(/^[\p{Script=Han}\d０-９\s·：:！!]+/u, "").trim();
  return en && /[a-z]{3}/i.test(en) ? en : null;
}

/** The show's Chinese name: 《…》 or the Chinese part of 【中文 English】. */
export function showName(title: string): string | null {
  const book = title.match(/《([^》]{1,40})》/)?.[1];
  if (book && HAN.test(book)) return book.trim();
  const bracket = title.match(/【([^】]{1,80})】/)?.[1];
  if (bracket) {
    const zh = bracket
      .match(/^[\p{Script=Han}\d０-９\s·：:！!]+/u)?.[0]
      ?.trim();
    if (zh && HAN.test(zh)) return zh;
  }
  return null;
}

export function parseTitle(title: string): ParsedTitle {
  if (NOT_EPISODE.test(title))
    return { kind: "skip", reason: "Trailer, clip or compilation" };
  const ep = EPISODE.map((re) => title.match(re)?.[1]).find(Boolean);
  if (!ep) return { kind: "skip", reason: "No episode number in the title" };
  const name = showName(title);
  if (!name) return { kind: "skip", reason: "No show name in the title" };
  const language = /MULTI-?SUB|MUTISUB/i.test(title)
    ? "Chinese · multi-sub"
    : /ENG\s?SUB|English sub/i.test(title)
      ? "Chinese · English sub"
      : "Chinese";
  return {
    kind: "episode",
    name,
    english: englishName(title),
    episode: Number(ep),
    language,
  };
}

/** For comparing names: no spaces or punctuation, full-width digits made ASCII. */
const CN_DIGIT: Record<string, number> = {
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
  十: 10,
};

/** For comparing names: no spaces or punctuation, full-width digits made ASCII, "第二季" written as "2". */
export const normName = (s: string) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/第([一二三四五六七八九十]|\d{1,2})季/g, (_, n: string) =>
      String(CN_DIGIT[n] ?? Number(n)),
    )
    .replace(/[\s·：:！!？?，,。.、\-—–_'"“”‘’()（）]/g, "");

/** The name without a season marker: "星河至尊第二季" / "少年白马醉春风2" → base, for a wider search. */
export const baseName = (s: string) =>
  s.replace(/\s*(第([一二三四五六七八九十]|\d{1,2})季|\d{1,2})$/, "").trim();

// ── per-channel title readers (Tencent, iQIYI, iQIYI Anime Asia) ────────────────────────────────────
// The default parseTitle above is kept exactly as it was for Youku and Bilibili.

export type TitleParser = "default" | "tencent" | "iqiyi" | "iqiyiAsia";

/** "六十三" / "一百零八" → 63 / 108 (up to 9999). */
export function cnNumber(s: string): number | null {
  if (/^\d+$/.test(s)) return Number(s);
  const unit: Record<string, number> = { 十: 10, 百: 100, 千: 1000 };
  let total = 0;
  let digit = 0;
  for (const ch of s) {
    if (ch === "零" || ch === "〇") continue;
    if (CN_DIGIT[ch] && ch !== "十") digit = CN_DIGIT[ch];
    else if (ch === "两") digit = 2;
    else if (unit[ch]) {
      total += (digit || 1) * unit[ch];
      digit = 0;
    } else return null;
  }
  const n = total + digit;
  return n > 0 ? n : null;
}

/** Episode number from "EP 168", "Ep01", "第63集", "第六十三集", "Episode 5". */
export function episodeNumber(s: string): number | null {
  const ascii =
    s.match(/\bEP\.?\s*(\d{1,4})\b/i) ?? s.match(/\bEpisode\s*(\d{1,4})\b/i);
  if (ascii) return Number(ascii[1]);
  const zh = s.match(
    /第\s*([\d零〇一二两三四五六七八九十百千]{1,8})\s*[话話集]/,
  );
  return zh ? cnNumber(zh[1]) : null;
}

const TAG = /【([^】]*)】/g;
const tagsOf = (t: string) => [...t.matchAll(TAG)].map((m) => m[1].trim());
const stripTags = (t: string) =>
  t.replace(TAG, " ").replace(/\s+/g, " ").trim();
const segments = (t: string) =>
  stripTags(t)
    .split(/[|｜]/)
    .map((s) => s.trim());
const IS_BRAND = /腾讯视频|爱奇艺|iQIYI|WeTV/i;

const languageOf = (title: string, fallback: string) =>
  /ENG(LISH)?\s?DUB/i.test(title)
    ? "English dub"
    : /MULTI[\s-]?SUB|MUTISUB/i.test(title)
      ? "Chinese · multi-sub"
      : /ENG\s?SUB|English sub/i.test(title)
        ? "Chinese · English sub"
        : fallback;

/** 《仙逆》Renegade Immortal EP 168 · 【会员抢先看】MULTI SUB《大王饶命 第3季》Master's Mercy 3 EP10 */
function parseTencent(title: string): ParsedTitle {
  if (NOT_EPISODE.test(title))
    return { kind: "skip", reason: "Trailer, clip or compilation" };
  if (/剧场版|\bmovie\b/i.test(title))
    return { kind: "skip", reason: "A film, not a series episode" };
  const name = title.match(/《([^》]{1,40})》/)?.[1]?.trim();
  if (!name || !HAN.test(name))
    return { kind: "skip", reason: "No show name in the title" };
  const episode = episodeNumber(title);
  if (!episode)
    return { kind: "skip", reason: "No episode number in the title" };
  // English name: the text after 》 up to the episode number or the next "|"
  const after = title.split("》")[1] ?? "";
  const english =
    after
      .split(/[|｜]/)[0]
      .replace(/\bEP\.?\s*\d+.*$/i, "")
      .replace(/MULTI[\s-]?SUB/gi, "")
      .trim() || null;
  return {
    kind: "episode",
    name,
    english: english && /[a-z]{3}/i.test(english) ? english : null,
    episode,
    language: languageOf(title, "Chinese · multi-sub"),
  };
}

/** 【限时免费】逆天邪神 年番 | EP64：… · 【Free】| 太古神尊 | EP05：… · 万界至尊 | EP174：… */
function parseIqiyi(title: string): ParsedTitle {
  const tags = tagsOf(title);
  // 【抢先看】 here is an ~8-minute early cut of the next episode, not the episode (unlike Tencent's 【会员抢先看】)
  if (tags.some((t) => /^抢先看$/.test(t)))
    return {
      kind: "skip",
      reason: "Early preview cut (抢先看), not the full episode",
    };
  if (
    NOT_EPISODE.test(title) ||
    /全集|即将上线|\bS\d+\s*[-~–—]\s*S\d+\b|\bPV\b/i.test(title)
  )
    return { kind: "skip", reason: "Trailer, clip or compilation" };
  const segs = segments(title);
  const at = segs.findIndex((s) => episodeNumber(s) != null);
  if (at < 0) return { kind: "skip", reason: "No episode number in the title" };
  const episode = episodeNumber(segs[at])!;
  // the show name is the segment before the episode one (or the text before "EP" in the same segment),
  // except in "headline | EP12：subtitle | 都市古仙医 | 爱奇艺国漫", where a catchy headline comes first
  let name =
    segs
      .slice(0, at)
      .reverse()
      .find((s) => s && !IS_BRAND.test(s)) ?? "";
  const after = segs
    .slice(at + 1)
    .find((s) => s && !IS_BRAND.test(s) && !/加入会员|会员专享|欢迎订阅|歡迎訂閱/.test(s));
  const headline = (s: string) =>
    /[！!？?，,。…“”"\s]|\p{Extended_Pictographic}/u.test(s) || s.length > 12;
  if (after && HAN.test(after) && !headline(after) && (!name || headline(name))) name = after;
  // "headline | EP20 百炼飞升录 | 爱奇艺国漫": the name follows the number (a subtitle would follow "：")
  const trailing = segs[at].match(/(?:EP\.?\s*\d+|第.+?[话話集])\s+([\p{Script=Han}\d]{2,20})$/iu)?.[1];
  if (trailing && (!name || headline(name))) name = trailing;
  if (!name)
    name = segs[at].replace(/\s*(EP\.?\s*\d+|第.+?[话話集]).*$/i, "").trim();
  // "《家道中二》火热开播！…": a 《name》 inside a headline is the show
  const book = name.match(/《([^》]{1,40})》/)?.[1]?.trim();
  if (book && HAN.test(book)) name = book;
  // "💕情人节快乐！万域之王": a greeting, then the name after the last ！ or emoji
  if (/[！!]|\p{Extended_Pictographic}/u.test(name) && !/[！!？?。…]\s*$/.test(name)) {
    const tail = name
      .split(/[！!]|\p{Extended_Pictographic}/u)
      .at(-1)
      ?.replace(/[\u200b\ufe0f]/g, "")
      .trim();
    if (tail && HAN.test(tail) && tail.length >= 2 && tail.length <= 12 && !headline(tail)) name = tail;
  }
  name = name
    .replace(/[《》]/g, "") // some uploads write 《name》 | EP1
    .replace(/\s*\d{1,2}\s*[-~–—]\s*\d{1,2}\s*季$/, "") // "一世独尊2-5季": a range of seasons, not one
    .trim();
  if (!name || !HAN.test(name))
    return { kind: "skip", reason: "No show name in the title" };
  return {
    kind: "episode",
    name,
    english: null,
    episode,
    language: languageOf(title, "Chinese"),
  };
}

/** The Great Ruler 2 | EP48 | iQIYI Anime Asia · Against the Gods Ⅱ | EP33 · 【END】Golden Curse | EP16 */
function parseIqiyiAsia(title: string): ParsedTitle {
  if (
    NOT_EPISODE.test(title) ||
    /collection|chapter|anime film|season one|\bS\d+\s*[-~–—]\s*S\d+\b/i.test(
      title,
    )
  )
    return {
      kind: "skip",
      reason: "Trailer, film, chapter cut or compilation",
    };
  const segs = segments(title);
  const at = segs.findIndex((s) => /^EP\.?\s*\d{1,4}$/i.test(s));
  if (at < 0) return { kind: "skip", reason: "No episode number in the title" };
  const english = segs
    .slice(0, at)
    .reverse()
    .find((s) => s && !IS_BRAND.test(s))
    ?.normalize("NFKC")
    .trim();
  if (!english || !/[a-z]{3}/i.test(english))
    return { kind: "skip", reason: "No show name in the title" };
  return {
    kind: "episode",
    name: english,
    english,
    episode: episodeNumber(segs[at])!,
    language: languageOf(title, "Chinese · English sub"),
  };
}

/** Read a title with the channel's own rules. "default" is the original parser, unchanged. */
export function parseTitleFor(title: string, parser: TitleParser): ParsedTitle {
  switch (parser) {
    case "tencent":
      return parseTencent(title);
    case "iqiyi":
      return parseIqiyi(title);
    case "iqiyiAsia":
      return parseIqiyiAsia(title);
    default:
      return parseTitle(title);
  }
}

/** "The Great Ruler 2" / "Against the Gods II" / "X Season 3" / "X 2nd Season" / "X S2" → base + season (1 if none). */
export function englishSeason(s: string): { base: string; season: number } {
  const t = s.normalize("NFKC").trim();
  const roman: Record<string, number> = { ii: 2, iii: 3, iv: 4, v: 5, vi: 6 };
  const m =
    t.match(/^(.*?)[\s:]+season\s*(\d{1,2})$/i) ??
    t.match(/^(.*?)[\s:]+(\d{1,2})(?:st|nd|rd|th)\s+season$/i) ??
    t.match(/^(.*?)\s*\bS(\d{1,2})$/) ??
    t.match(/^(.*?)\s+(\d{1,2})$/) ??
    t.match(/^(.*?)\s+(II|III|IV|V|VI)$/i);
  if (!m || !m[1].trim()) return { base: t, season: 1 };
  const n = /^\d+$/.test(m[2]) ? Number(m[2]) : roman[m[2].toLowerCase()];
  return { base: m[1].trim(), season: n ?? 1 };
}
