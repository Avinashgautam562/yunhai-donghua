import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { gql } from "../anilist";
import { englishSeason, normName } from "../importer/parse";
import { getLocalShows } from "../local-shows";
import { initialsOf } from "../pinyin";
import { getSourceIndex, SOURCES_TAG } from "../sources";

/**
 * Step 2 of docs/data-model-plan.md: a PROPOSAL of shows and seasons for everything with videos on Yunhai.
 * Read-only: nothing here writes. The admin reviews it at /admin/model before anything is saved.
 *
 * 1. Walk AniList's PREQUEL / SEQUEL / PARENT links from every AniList id with videos (Chinese entries only).
 * 2. Connected entries are one show. The only split: "name + number + new subtitle" when the bare name is in
 *    the franchise too (斗罗大陆2绝世唐门 is its own show). "牧神记2" / "不良人Ⅵ" are seasons 2 and 6;
 *    "斗罗大陆 阿银复活" is an arc. Any other differently named entry stays in, flagged for review.
 * 3. Seasons in start-date order, each with a kind (season / arc / film / special / recap).
 * Yunhai's own pages (no AniList entry) become one-season shows.
 */

export type SeasonKind = "season" | "arc" | "film" | "special" | "recap";

export type ProposedSeason = {
  anilistId: number | null;
  /** Yunhai's own page id (9000001+), for shows AniList doesn't list. */
  localId: number | null;
  bangumiId: number | null;
  kind: SeasonKind;
  number: number | null;
  sortOrder: number;
  title: string;
  native: string | null;
  format: string | null;
  status: string | null;
  startsOn: string | null;
  episodeCount: number | null;
  /** Episodes with videos on Yunhai. */
  videos: number;
};

export type ProposedShow = {
  /** Stable key for review edits: the smallest AniList id (or local id) in the group. */
  key: string;
  slug: string;
  titleEn: string | null;
  titleZh: string;
  titlePinyin: string | null;
  status: "airing" | "finished" | "upcoming" | "hiatus";
  posterUrl: string | null;
  bannerUrl: string | null;
  synopsis: string | null;
  seasons: ProposedSeason[];
  aliases: { alias: string; kind: "en" | "zh" | "pinyin" | "romaji" | "abbr" | "other" }[];
  /** Why this group deserves a look in review. */
  flags: string[];
};

export type Proposal = {
  builtAt: string;
  shows: ProposedShow[];
  stats: {
    anilistIdsWithVideos: number;
    localPages: number;
    entriesRead: number;
    shows: number;
    seasons: number;
    flagged: number;
  };
};

type Entry = {
  id: number;
  countryOfOrigin: string | null;
  format: string | null;
  status: string | null;
  episodes: number | null;
  startDate: { year: number | null; month: number | null; day: number | null };
  title: { romaji: string | null; english: string | null; native: string | null };
  synonyms: string[];
  coverImage: { extraLarge: string | null; large: string | null };
  bannerImage: string | null;
  description: string | null;
  relations: { edges: { relationType: string; node: { id: number; type: string; countryOfOrigin: string | null } }[] };
};

const GROUPING = new Set(["PREQUEL", "SEQUEL", "PARENT"]);
const LISTED = new Set(["CN", "TW"]);
/** Safety cap on the walk: a franchise can link to hundreds of entries. */
const MAX_ENTRIES = 2500;

const FIELDS = `
  id countryOfOrigin format status episodes
  startDate { year month day }
  title { romaji english native }
  synonyms
  coverImage { extraLarge large }
  bannerImage
  description(asHtml: false)
  relations { edges { relationType node { id type countryOfOrigin } } }
`;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let lastCall = 0;

/**
 * One batch, one request at a time and at most one every 2.5 s: AniList allows about 30 a minute and the live site
 * shares that. When AniList stays busy, wait 20 s and try again (3 times) rather than fail the whole walk.
 */
async function paced(ids: number[]): Promise<{ Page: { media: Entry[] } }> {
  for (let attempt = 0; ; attempt++) {
    await sleep(Math.max(0, lastCall + 2500 - Date.now()));
    lastCall = Date.now();
    try {
      return await gql<{ Page: { media: Entry[] } }>(
        `query ($ids: [Int]) { Page(perPage: 50) { media(id_in: $ids, type: ANIME) { ${FIELDS} } } }`,
        { ids },
      );
    } catch (e) {
      if (attempt >= 2) throw e;
      await sleep(20_000);
    }
  }
}

/** Every AniList entry reachable from the given ids through grouping links (Chinese entries only). Cached. */
async function readGraph(start: number[]): Promise<Entry[]> {
  "use cache";
  cacheTag(SOURCES_TAG);
  cacheLife("hours");
  const seen = new Map<number, Entry>();
  // a page with videos is kept whatever AniList's country says (侍灵演武 is filed under JP)
  const withVideos = new Set(start);
  let queue = [...withVideos];
  while (queue.length && seen.size < MAX_ENTRIES) {
    const batch = queue.slice(0, 50);
    queue = queue.slice(50);
    const page = await paced(batch);
    for (const e of page.Page.media) {
      if (!LISTED.has(e.countryOfOrigin ?? "") && !withVideos.has(e.id)) continue;
      seen.set(e.id, e);
      for (const r of e.relations.edges) {
        const n = r.node;
        if (
          GROUPING.has(r.relationType) &&
          n.type === "ANIME" &&
          LISTED.has(n.countryOfOrigin ?? "") &&
          !seen.has(n.id) &&
          !queue.includes(n.id) &&
          !batch.includes(n.id)
        )
          queue.push(n.id);
      }
    }
  }
  return [...seen.values()];
}

// ── names ──

const SEASON_MARK =
  /\s*(第[一二三四五六七八九十百\d]{1,3}[季部]|[第]?[一二三四五六七八九十\d]{1,3}季|年番|剧场版|劇場版|特别篇|特別篇|番外篇?|精编版|總集篇|总集篇|动态漫)\s*/g;

/**
 * The show's name without season or arc wording: "斗罗大陆 阿银复活" → 斗罗大陆, "完美世界 第四季" → 完美世界,
 * "仙逆 剧场版 神临之战" → 仙逆. A digit glued to the name stays ("斗罗大陆2"): that's a different story.
 */
export function titleRoot(native: string): string {
  const s = cleanTitle(native);
  let head = s.split(/[\s:：|｜—–\-_(（【「《]/)[0].trim();
  // "灵笼·中章" → 灵笼, but "镜·双城" keeps its dot: one character isn't a name
  const dot = head.split(/[·・]/)[0];
  if (dot.length >= 2) head = dot;
  return head || s;
}

/** Season wording, a year in brackets ("逆天邪神 (2023)") and a Latin tag in front ("md 风起洛阳") taken out. */
const cleanTitle = (native: string) =>
  native
    .normalize("NFKC")
    .replace(SEASON_MARK, " ")
    .replace(/[(（]\d{4}[)）]/g, " ")
    .replace(/^[A-Za-z0-9]{1,4}\s+(?=\p{Script=Han})/u, "")
    .trim();

/** Text after the root, ignoring season wording: the arc or film subtitle. */
const subtitleOf = (native: string) =>
  cleanTitle(native)
    .slice(titleRoot(native).length)
    .replace(/^[\s:：·・|｜—–\-_]+/, "")
    .trim();

const ROMAN: Record<string, number> = { ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10 };

/** A number glued to the end of the name: "牧神记2" → 2, "画江湖之不良人Ⅵ" → 6 (NFKC makes Ⅵ "VI"). */
function gluedNumber(root: string): { base: string; n: number } | null {
  const m = root.normalize("NFKC").match(/^(.*\p{Script=Han})\s*(\d{1,2}|[IVX]{1,4})$/u);
  if (!m) return null;
  const n = /^\d+$/.test(m[2]) ? Number(m[2]) : ROMAN[m[2].toLowerCase()];
  return n && n > 1 ? { base: m[1], n } : null;
}

/** "斗罗大陆2绝世唐门" → base 斗罗大陆: a numbered sequel with a new subtitle, a show of its own. */
function sequelBase(root: string): string | null {
  const m = root.normalize("NFKC").match(/^(.*\p{Script=Han})\s*(\d{1,2}|[IVX]{1,4})\s*(\p{Script=Han}.+)$/u);
  return m ? m[1] : null;
}

function nativeMarker(n: string): number | null {
  const m = n.match(/第([一二三四五六七八九十\d]{1,3})[季部]/);
  if (!m) return null;
  const CN: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
  return /^\d+$/.test(m[1]) ? Number(m[1]) : (CN[m[1]] ?? null);
}

/** "苍兰诀 下部": the second half of a season, not a new one. */
const HALF = /上部|下部|上半|下半|上卷|下卷|中章|\s[上下]$/;

/** The season number an entry names itself. `root` is the show's name: "剑网3" is a name, "牧神记2" is season 2. */
/** The second (or third) half of a season: "苍兰诀 下部", or "非人哉 2" that AniList calls "Fei Ren Zai Part 2". */
const isHalf = (e: Entry) =>
  HALF.test(e.title.native ?? "") ||
  (!nativeMarker(e.title.native ?? "") && /\bpart\s*(2|3|two|three|ii|iii)\b/i.test(`${e.title.english} ${e.title.romaji}`));

function seasonMarker(e: Entry, root: string): number | null {
  const n = e.title.native ?? "";
  const glued = gluedNumber(titleRoot(n));
  // "牧神记2" is season 2; in "剑网3…" the 3 is the name, so look further
  if (glued && normName(glued.base) === normName(root)) return glued.n;
  // "年番2" is the second YEAR of yearly episodes, not season 2; a half's English "Season 2" is wrong too
  if (/年番/.test(n) || isHalf(e)) return nativeMarker(n);
  const own = nativeMarker(n);
  if (own) return own;
  // "剑网3": the number is part of the name, so an English "3" means nothing
  if (/\d$/.test(titleRoot(n))) return null;
  const en = e.title.english ?? e.title.romaji ?? "";
  const s = englishSeason(en);
  return s.season > 1 ? s.season : null;
}

const slugify = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 70)
    .replace(/-+$/g, "");

const isoDate = (d: Entry["startDate"]) =>
  d.year ? `${d.year}-${String(d.month ?? 1).padStart(2, "0")}-${String(d.day ?? 1).padStart(2, "0")}` : null;

/** Films, recaps and specials: they sit beside the seasons and never decide how a franchise is split. */
function sideKind(e: Entry): SeasonKind | null {
  const n = e.title.native ?? "";
  if (e.format === "MOVIE" || /剧场版|劇場版/.test(n)) return "film";
  if (/精编|总集|總集/.test(n)) return "recap";
  // prequels (前传) and remakes (重制版) sit beside the seasons, not in their numbering
  if (["SPECIAL", "OVA", "MUSIC"].includes(e.format ?? "") || /番外|特别篇|特別篇|小剧场|短片|前瞻|前传|前傳|重制版|重製版/.test(n))
    return "special";
  return null;
}

/** The name without a glued season number: "狂王2" → 狂王. */
const rootBase = (e: Entry) => {
  const r = titleRoot(e.title.native ?? e.title.romaji ?? String(e.id));
  return normName(gluedNumber(r)?.base ?? r);
};

const byDate = (a: Entry, b: Entry) =>
  (isoDate(a.startDate) ?? "9999").localeCompare(isoDate(b.startDate) ?? "9999") || a.id - b.id;

/**
 * Does a differently named season belong to the show? Yes when the Chinese names share the show's name
 * (萌妻食神之再结良缘, 今天开始闪耀登场) or its English/pinyin title starts with the show's ("The Girl Downstairs 2").
 * No for a spin-off with a name of its own (犬之茗 beside 猫之茗, 狂王 beside 西行纪).
 */
function belongs(e: Entry, anchor: Entry): boolean {
  const r = rootBase(e);
  const show = rootBase(anchor);
  if (r.includes(show) || show.includes(r)) return true;
  let common = 0;
  while (common < Math.min(r.length, show.length) && r[common] === show[common]) common++;
  if (common >= 3) return true;
  const names = [anchor.title.english, anchor.title.romaji].filter(Boolean).map((t) => normName(englishSeason(t!).base));
  const own = [e.title.english, e.title.romaji].filter(Boolean).map((t) => normName(t!));
  return own.some((o) => names.some((n) => n.length >= 4 && o.startsWith(n)));
}

function kindOf(e: Entry, hasBareRoot: boolean, root: string): SeasonKind {
  const n = e.title.native ?? "";
  const side = sideKind(e);
  if (side) return side;
  // "师兄啊师兄 最终季": the final season is a season, whatever its subtitle
  if (/最终季|最終季/.test(n)) return "season";
  // AniList splits some long shows into arcs ("斗罗大陆 阿银复活"): a subtitle, no season number, and the bare
  // show exists in the group
  if (hasBareRoot && titleRoot(n) === root && /\D/.test(subtitleOf(n)) && seasonMarker(e, root) == null) return "arc";
  // "时光代理人英都篇": a named part ending in 篇 between seasons
  if (titleRoot(n) !== root && !gluedNumber(titleRoot(n)) && /篇$/.test(titleRoot(n))) return "arc";
  return "season";
}

// ── the proposal ──

export async function buildProposal(): Promise<Proposal> {
  const index = await getSourceIndex();
  const localPages = (await getLocalShows()).filter((s) => !s.movedTo && index[s.id]?.length);
  const withVideos = Object.keys(index)
    .map(Number)
    .filter((id) => id < 9_000_000);
  const entries = await readGraph(withVideos);
  const byId = new Map(entries.map((e) => [e.id, e]));

  // connected groups (union-find over grouping links inside the graph)
  const parent = new Map<number, number>(entries.map((e) => [e.id, e.id]));
  const find = (x: number): number => {
    while (parent.get(x) !== x) {
      parent.set(x, parent.get(parent.get(x)!)!);
      x = parent.get(x)!;
    }
    return x;
  };
  for (const e of entries)
    for (const r of e.relations.edges)
      if (GROUPING.has(r.relationType) && byId.has(r.node.id)) parent.set(find(e.id), find(r.node.id));
  const groups = new Map<number, Entry[]>();
  for (const e of entries) groups.set(find(e.id), [...(groups.get(find(e.id)) ?? []), e]);

  const shows: ProposedShow[] = [];
  for (const group of groups.values()) {
    // only franchises with something on Yunhai
    if (!group.some((e) => index[e.id]?.length)) continue;
    const rootOf = (e: Entry) => normName(titleRoot(e.title.native ?? e.title.romaji ?? String(e.id)));
    const allRoots = new Set(group.map(rootOf));
    const parts = new Map<string, Entry[]>();
    for (const e of group) {
      const base = sequelBase(rootOf(e));
      const key = base && allRoots.has(normName(base)) ? rootOf(e) : "";
      parts.set(key, [...(parts.get(key) ?? []), e]);
    }
    // spin-offs with a name of their own become shows of their own (grouped by name: 狂王 and 狂王2 together)
    for (const [key, part] of [...parts]) {
      const anchor = [...part].sort(byDate).find((e) => !sideKind(e));
      if (!anchor) continue;
      for (const e of part) {
        if (e === anchor || sideKind(e) || belongs(e, anchor)) continue;
        const spin = `spin:${rootBase(e)}`;
        parts.set(key, parts.get(key)!.filter((x) => x !== e));
        parts.set(spin, [...(parts.get(spin) ?? []), e]);
      }
    }
    for (const [key, part] of parts) {
      // a split-off sequel with nothing on Yunhai is left out (it can come later)
      if (!part.some((e) => index[e.id]?.length)) continue;
      const show = proposeShow(part, index);
      if (key.startsWith("spin:")) show.flags.push("Spin-off split into its own show");
      else if (parts.size > 1) show.flags.push(`Split from a franchise into ${parts.size} shows`);
      shows.push(show);
    }
  }
  for (const l of localPages) shows.push(proposeLocal(l, index));

  // unique slugs: add the start year, then the key
  const used = new Set<string>();
  for (const s of shows.sort((a, b) => (b.seasons[0]?.videos ?? 0) - (a.seasons[0]?.videos ?? 0))) {
    let slug = s.slug || "show";
    if (used.has(slug)) {
      const year = s.seasons.find((x) => x.startsOn)?.startsOn?.slice(0, 4);
      slug = year && !used.has(`${slug}-${year}`) ? `${slug}-${year}` : `${slug}-${s.key}`;
      s.flags.push("Slug clash: year or id added");
    }
    used.add(slug);
    s.slug = slug;
  }
  shows.sort((a, b) => a.slug.localeCompare(b.slug));

  return {
    builtAt: new Date().toISOString(),
    shows,
    stats: {
      anilistIdsWithVideos: withVideos.length,
      localPages: localPages.length,
      entriesRead: entries.length,
      shows: shows.length,
      seasons: shows.reduce((n, s) => n + s.seasons.length, 0),
      flagged: shows.filter((s) => s.flags.length).length,
    },
  };
}

function proposeShow(part: Entry[], index: Record<number, { episode: number }[]>): ProposedShow {
  const flags: string[] = [];
  const sorted = [...part].sort(
    (a, b) => (isoDate(a.startDate) ?? "9999").localeCompare(isoDate(b.startDate) ?? "9999") || a.id - b.id,
  );
  const root = titleRoot(sorted[0].title.native ?? sorted[0].title.romaji ?? "");
  const odd = sorted.filter((e) => {
    const r = titleRoot(e.title.native ?? "");
    return normName(r) !== normName(root) && normName(gluedNumber(r)?.base ?? "") !== normName(root);
  });
  if (odd.length) flags.push(`Differently named entries kept in: ${odd.map((e) => e.title.native).join(", ")}`);
  const hasBareRoot = sorted.some(
    (e) => ["TV", "ONA", "TV_SHORT"].includes(e.format ?? "") && !subtitleOf(e.title.native ?? "") && seasonMarker(e, root) == null,
  );

  // seasons get numbers: their own marker first (two parts of one season share it), then the free numbers in order
  const kinds = sorted.map((e) => kindOf(e, hasBareRoot, root));
  const own = sorted.map((e, i) => (kinds[i] === "season" ? seasonMarker(e, root) : null));
  const taken = new Set(own.filter((n): n is number => n != null));
  for (const n of taken) if (own.filter((x) => x === n).length > 1) flags.push(`Season ${n} is in more than one part`);
  let next = 1;
  let last: number | null = null;
  const numbers = own.map((n, i) => {
    if (kinds[i] !== "season") return null;
    if (n == null && last != null && isHalf(sorted[i])) n = last; // a half: same season
    if (n == null) {
      while (taken.has(next)) next++;
      // a guess must keep airing order: "剑网3…之长漂" aired before the named 第三季, so it can't be season 4
      if (own.some((m, j) => j > i && m != null && m < next)) {
        kinds[i] = "arc";
        return null;
      }
      taken.add(next);
      n = next;
    }
    last = n;
    return n;
  });
  // arcs that fill a gap exactly are its seasons: 妖神记 2 → 影妖篇, 黑狱篇 → 5 makes them 3 and 4
  const seasonAt = sorted.map((_, i) => i).filter((i) => numbers[i] != null);
  for (let k = 0; k + 1 < seasonAt.length; k++) {
    const [a, b] = [seasonAt[k], seasonAt[k + 1]];
    const gap = numbers[b]! - numbers[a]! - 1;
    const arcs = sorted.map((_, i) => i).filter((i) => i > a && i < b && kinds[i] === "arc");
    if (gap > 0 && arcs.length === gap)
      arcs.forEach((i, m) => {
        kinds[i] = "season";
        numbers[i] = numbers[a]! + 1 + m;
      });
  }
  const seasons: ProposedSeason[] = sorted.map((e, i) => {
    const kind = kinds[i];
    const number = numbers[i];
    return {
      anilistId: e.id,
      localId: null,
      bangumiId: null,
      kind,
      number,
      sortOrder: i + 1,
      title: e.title.english ?? e.title.romaji ?? e.title.native ?? `#${e.id}`,
      native: e.title.native,
      format: e.format,
      status: e.status,
      startsOn: isoDate(e.startDate),
      episodeCount: e.episodes,
      videos: index[e.id]?.length ?? 0,
    };
  });

  // the show is named after its bare entry ("斗罗大陆"), else its first season
  const bare = sorted.find(
    (e, i) => seasons[i].kind === "season" && !subtitleOf(e.title.native ?? "") && normName(titleRoot(e.title.native ?? "")) === normName(root),
  );
  const main = bare ?? sorted.find((_, i) => seasons[i].kind === "season") ?? sorted[0];
  // "Huyao Xiao Hongniang: Xiasha" names an arc, not the show: keep what's before the colon
  const nameOf = (t: string | null) => {
    if (!t) return null;
    const base = englishSeason(t.replace(/\s*\(\d{4}\)/g, "")).base;
    const cut = subtitleOf(main.title.native ?? "") ? base.split(/\s*[:：]\s*|\s+-\s+/)[0] : base;
    return cut.trim() || null;
  };
  const english = nameOf(main.title.english);
  const pinyin = nameOf(main.title.romaji);
  if (!english) flags.push("No English title: slug from pinyin");
  if (KANA.test(main.title.native ?? "") && !chineseName(main)) flags.push("Chinese title is the Japanese one: AniList has no Chinese name");
  if (seasons.some((s) => s.kind === "arc")) flags.push(`${seasons.filter((s) => s.kind === "arc").length} arcs`);
  const guessed = sorted.filter((e, i) => seasons[i].kind === "season" && seasons[i].number! > 1 && seasonMarker(e, root) == null);
  if (guessed.length) flags.push("Season numbers guessed from order");
  const used = [...new Set(seasons.map((x) => x.number).filter((n): n is number => n != null))].sort((a, b) => a - b);
  const missing = used.length ? Array.from({ length: used.at(-1)! }, (_, i) => i + 1).filter((n) => !used.includes(n)) : [];
  if (missing.length) flags.push(`Season numbers skip ${missing.join(", ")}`);

  const statuses = part.map((e) => e.status);
  const status = statuses.includes("RELEASING")
    ? "airing"
    : statuses.includes("HIATUS")
      ? "hiatus"
      : statuses.every((s) => s === "NOT_YET_RELEASED")
        ? "upcoming"
        : "finished";
  const latestWithBanner = [...sorted].reverse().find((e) => e.bannerImage);

  return {
    key: String(Math.min(...part.map((e) => e.id))),
    slug: slugify(english ?? pinyin ?? "") || `show-${main.id}`,
    titleEn: english,
    titleZh: chineseName(main) || titleRoot(main.title.native ?? "") || root || main.title.native || main.title.romaji || `#${main.id}`,
    titlePinyin: pinyin,
    status,
    posterUrl: main.coverImage.extraLarge ?? main.coverImage.large,
    bannerUrl: latestWithBanner?.bannerImage ?? null,
    synopsis: main.description,
    seasons,
    aliases: aliasesOf(part, root),
    flags,
  };
}

const KANA = /[\u3040-\u30ff]/;
/** AniList files a few Chinese shows under their Japanese release (時間の支配者): use a Chinese alternative title then. */
function chineseName(e: Entry): string | null {
  if (!KANA.test(e.title.native ?? "")) return null;
  return e.synonyms.find((x) => /\p{Script=Han}/u.test(x) && !KANA.test(x) && x.length <= 300) ?? null;
}

function aliasesOf(part: Entry[], root: string): ProposedShow["aliases"] {
  const out: ProposedShow["aliases"] = [];
  const seen = new Set<string>();
  const add = (alias: string | null | undefined, kind: ProposedShow["aliases"][number]["kind"]) => {
    const a = alias?.trim();
    if (!a || a.length > 300) return;
    const k = normName(a);
    if (!k || seen.has(k)) return;
    seen.add(k);
    out.push({ alias: a, kind });
  };
  add(root, "zh");
  for (const e of part) {
    add(e.title.english, "en");
    add(e.title.native, "zh");
    add(e.title.romaji, "pinyin");
    for (const s of e.synonyms) add(s, /\p{Script=Han}/u.test(s) ? "zh" : "other");
  }
  for (const e of part) for (const i of initialsOf(e.title.romaji ?? "")) if (i.length >= 3) add(i, "abbr");
  return out;
}

function proposeLocal(
  l: Awaited<ReturnType<typeof getLocalShows>>[number],
  index: Record<number, { episode: number }[]>,
): ProposedShow {
  const b = l.bangumi ?? null;
  const english = l.title && !/\p{Script=Han}/u.test(l.title) ? l.title : null;
  const aliases: ProposedShow["aliases"] = [];
  const seen = new Set<string>();
  for (const [alias, kind] of [
    [l.native, "zh"],
    [english, "en"],
    ...l.synonyms.map((s) => [s, /\p{Script=Han}/u.test(s) ? "zh" : "other"]),
    ...(b ? [[b.name, "zh"], ...b.aliases.map((a) => [a, "zh"])] : []),
  ] as [string | null, ProposedShow["aliases"][number]["kind"]][]) {
    const k = alias ? normName(alias) : "";
    if (!alias || !k || seen.has(k)) continue;
    seen.add(k);
    aliases.push({ alias, kind });
  }
  return {
    key: String(l.id),
    slug: slugify(english ?? "") || `show-${l.id}`,
    titleEn: english,
    titleZh: l.native || l.name,
    titlePinyin: null,
    status: l.status === "RELEASING" ? "airing" : "finished",
    posterUrl: b?.cover ?? l.cover,
    bannerUrl: b?.cover && l.cover ? l.cover : null,
    synopsis: l.description || b?.summary || null,
    seasons: [
      {
        anilistId: null,
        localId: l.id,
        bangumiId: b?.id ?? null,
        kind: "season",
        number: 1,
        sortOrder: 1,
        title: l.title,
        native: l.native,
        format: b?.format ?? "ONA",
        status: l.status,
        startsOn: b?.startDate.year ? `${b.startDate.year}-${String(b.startDate.month ?? 1).padStart(2, "0")}-${String(b.startDate.day ?? 1).padStart(2, "0")}` : l.year ? `${l.year}-01-01` : null,
        episodeCount: l.episodes ?? b?.episodes ?? null,
        videos: index[l.id]?.length ?? 0,
      },
    ],
    aliases,
    flags: ["Yunhai's own page (not on AniList)", ...(english ? [] : ["No English title: slug from id"])],
  };
}
