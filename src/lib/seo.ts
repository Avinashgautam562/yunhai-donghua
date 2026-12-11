import "server-only";
import type { Metadata } from "next";
import { getMedia } from "./anilist";
import { plainText, titleOf } from "./format";
import { getSourceIndex } from "./sources";
import { absoluteUrl, metaDescription, pageMeta } from "./site";

/** getMedia, or null when AniList has no such id (it answers with an error). */
async function mediaOrNull(id: number) {
  if (!Number.isInteger(id) || id <= 0) return null;
  try {
    return await getMedia(id);
  } catch {
    return null;
  }
}

const NOT_FOUND: Metadata = { title: "Not found", robots: { index: false } };

/** First paragraph of a show's synopsis, trimmed for a meta description. */
function synopsis(description: string | null) {
  const first = plainText(description)
    .filter((p) => !/^\(?source:/i.test(p))
    .join(" ");
  return first ? metaDescription(first) : null;
}

/** A show page. `at` gives its own address and, for a whole show, its name (default: /anime/<id>, AniList's title). */
export async function showMetadata(id: number, at?: { path: string; title?: string }): Promise<Metadata> {
  const m = await mediaOrNull(id);
  if (!m) return NOT_FOUND;
  const title = at?.title ?? titleOf(m);
  const native = m.title.native && m.title.native !== title ? ` (${m.title.native})` : "";
  return pageMeta({
    title,
    description:
      synopsis(m.description) ??
      `${title}${native}: donghua guide, airing schedule and official free episodes on Yunhai.`,
    path: at?.path ?? `/anime/${m.id}`,
    image: m.coverImage.extraLarge || m.coverImage.large,
    imageAlt: `${title} poster`,
    type: "video.tv_show",
  });
}

/** A watch page; `path` is its own address (default /anime/<id>/watch/<ep>). */
export async function watchMetadata(id: number, episode: number, path?: string): Promise<Metadata> {
  const [m, index] = await Promise.all([mediaOrNull(id), getSourceIndex()]);
  if (!m || !Number.isInteger(episode)) return NOT_FOUND;
  const title = titleOf(m);
  // YouTube's stored thumbnails are the 320px "mq" size; "hq" (480px) exists for every video and previews better
  const thumb = index[m.id]
    ?.find((e) => e.episode === episode)
    ?.thumbnail?.replace(/\/mqdefault\.jpg$/, "/hqdefault.jpg");
  const native = m.title.native && m.title.native !== title ? ` (${m.title.native})` : "";
  return pageMeta({
    title: `${title} - Episode ${episode}`,
    description: metaDescription(
      `Watch ${title}${native} episode ${episode}, embedded from the official YouTube channel. ${synopsis(m.description) ?? ""}`,
    ),
    path: path ?? `/anime/${m.id}/watch/${episode}`,
    image: thumb || m.coverImage.extraLarge || m.coverImage.large,
    imageAlt: `${title} episode ${episode}`,
    type: "video.episode",
  });
}

type SeriesInput = {
  id: number;
  title: { romaji: string | null; english: string | null; native: string | null };
  description: string | null;
  coverImage: { extraLarge: string | null; large: string | null };
  genres: string[];
  episodes: number | null;
  studios: { nodes: { name: string }[] };
  startDate?: { year: number | null; month: number | null; day: number | null };
};

const isoDate = (d?: { year: number | null; month: number | null; day: number | null }) =>
  d?.year
    ? [d.year, d.month, d.day]
        .filter((x): x is number => x !== null)
        .map((x, i) => (i ? String(x).padStart(2, "0") : String(x)))
        .join("-")
    : undefined;

/** schema.org TVSeries for a show page. */
export function seriesJsonLd(m: SeriesInput, at?: { url: string; name?: string }) {
  const name = at?.name ?? titleOf(m);
  const alternates = [m.title.native, m.title.romaji].filter(
    (t): t is string => Boolean(t) && t !== name,
  );
  return {
    "@context": "https://schema.org",
    "@type": "TVSeries",
    name,
    ...(alternates.length ? { alternateName: alternates } : {}),
    url: absoluteUrl(at?.url ?? `/anime/${m.id}`),
    ...(synopsis(m.description) ? { description: synopsis(m.description) } : {}),
    ...(m.coverImage.extraLarge || m.coverImage.large
      ? { image: m.coverImage.extraLarge || m.coverImage.large }
      : {}),
    ...(m.genres.length ? { genre: m.genres } : {}),
    ...(m.episodes ? { numberOfEpisodes: m.episodes } : {}),
    ...(isoDate(m.startDate) ? { startDate: isoDate(m.startDate) } : {}),
    ...(m.studios.nodes.length
      ? { productionCompany: m.studios.nodes.map((s) => ({ "@type": "Organization", name: s.name })) }
      : {}),
    inLanguage: "zh",
  };
}

/** schema.org TVEpisode for a watch page. */
export function episodeJsonLd(
  m: SeriesInput,
  episode: number,
  thumbnail: string | null | undefined,
  at: { url: string; seriesUrl: string },
) {
  const name = titleOf(m);
  return {
    "@context": "https://schema.org",
    "@type": "TVEpisode",
    name: `${name} - Episode ${episode}`,
    episodeNumber: episode,
    url: absoluteUrl(at.url),
    ...(thumbnail || m.coverImage.large ? { image: thumbnail || m.coverImage.large } : {}),
    inLanguage: "zh",
    partOfSeries: {
      "@type": "TVSeries",
      name,
      url: absoluteUrl(at.seriesUrl),
    },
  };
}
