import "server-only";
import type { Metadata } from "next";
import { getMedia } from "./anilist";
import { plainText, titleOf } from "./format";
import { getSourceIndex } from "./sources";
import { metaDescription, pageMeta } from "./site";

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

export async function showMetadata(id: number): Promise<Metadata> {
  const m = await mediaOrNull(id);
  if (!m) return NOT_FOUND;
  const title = titleOf(m);
  const native = m.title.native && m.title.native !== title ? ` (${m.title.native})` : "";
  return pageMeta({
    title,
    description:
      synopsis(m.description) ??
      `${title}${native}: donghua guide, airing schedule and official free episodes on Yunhai.`,
    path: `/anime/${m.id}`,
    image: m.coverImage.extraLarge || m.coverImage.large,
    imageAlt: `${title} poster`,
    type: "video.tv_show",
  });
}

export async function watchMetadata(id: number, episode: number): Promise<Metadata> {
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
    path: `/anime/${m.id}/watch/${episode}`,
    image: thumb || m.coverImage.extraLarge || m.coverImage.large,
    imageAlt: `${title} episode ${episode}`,
    type: "video.episode",
  });
}
