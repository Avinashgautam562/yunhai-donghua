import type { Media } from "./anilist";

export const titleOf = (m: Pick<Media, "title">) =>
  m.title.english || m.title.romaji || m.title.native || "Untitled";

const FORMATS: Record<string, string> = {
  TV: "Series",
  TV_SHORT: "Short",
  MOVIE: "Movie",
  ONA: "ONA",
  OVA: "OVA",
  SPECIAL: "Special",
};
export const formatOf = (f: string | null) => (f ? (FORMATS[f] ?? f) : "");

const STATUS: Record<string, string> = {
  RELEASING: "Ongoing",
  FINISHED: "Completed",
  NOT_YET_RELEASED: "Upcoming",
  CANCELLED: "Cancelled",
  HIATUS: "Hiatus",
};
export const statusOf = (s: string | null) => (s ? (STATUS[s] ?? s) : "");

/** AniList descriptions contain <br>, <i> and the occasional link. Render as plain paragraphs. */
export function plainText(html: string | null) {
  if (!html) return [];
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&rsquo;/g, "'")
    .replace(/&amp;/g, "&")
    .split(/\n{2,}|\n/)
    .map((p) => p.trim())
    .filter(Boolean);
}

export const score = (s: number | null) => (s ? (s / 10).toFixed(1) : "–");
