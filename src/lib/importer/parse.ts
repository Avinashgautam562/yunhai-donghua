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
  /预告|花絮|看点|精彩|片段|应援|特辑|配音|合集|幕后|主题曲|片头|片尾|名场面|混剪|trailer|preview|highlight|teaser|recap|compilation|#shorts|\bshorts\b|\b(pv|op|ed|mv|clip|cut)\b|\bfull\b|EP\s?\d+\s?[-~–—]\s?\d+|第\s*\d+\s*[-~–—]\s*\d+\s*[话話集]/i;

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
