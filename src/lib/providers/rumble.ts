import "server-only";
import { fetchJson, str, toUrl, type ProviderAdapter } from "./types";

// Rumble's embed id (e.g. v7hb03o) is NOT the id in the page address; oEmbed tells us the real one.
const EMBED_ID = /^v[a-z0-9]{4,10}$/i;

const oembed = (pageOrEmbedUrl: string) =>
  fetchJson(
    `https://rumble.com/api/Media/oembed.json?url=${encodeURIComponent(pageOrEmbedUrl)}`,
  );

function normalise(input: string) {
  const url = toUrl(input);
  if (!url || url.hostname.replace(/^www\./, "") !== "rumble.com") return null;
  // video pages: /v6abc12-some-title.html   embeds: /embed/v7hb03o/
  return /^\/(v[a-z0-9]+-[^/]*\.html|embed\/v[a-z0-9]+\/?)$/i.test(url.pathname)
    ? `https://rumble.com${url.pathname}`
    : null;
}

export const rumble: ProviderAdapter = {
  id: "rumble",
  async resolve(input) {
    const page = normalise(input);
    if (!page)
      return {
        ok: false,
        error: "That isn't a Rumble video link (rumble.com/v…html).",
      };
    const { status, body } = await oembed(page);
    if (status === 404)
      return {
        ok: false,
        error:
          "Rumble couldn't find that video (removed, private or wrong link).",
      };
    if (status !== 200 || !body)
      return {
        ok: false,
        error: "Couldn't reach Rumble. Try again in a minute.",
      };
    const src = String(body.html ?? "").match(
      /src="(https:\/\/rumble\.com\/embed\/(v[a-z0-9]+)\/[^"]*)"/i,
    );
    if (!src || !EMBED_ID.test(src[2]))
      return {
        ok: false,
        error: "Rumble didn't return an embeddable player for this video.",
      };
    return {
      ok: true,
      source: {
        videoId: src[2],
        embedUrl: `https://rumble.com/embed/${src[2]}/`,
        title: str(body.title),
        uploader: str(body.author_name),
        uploaderUrl: str(body.author_url),
        thumbnail: str(body.thumbnail_url),
      },
    };
  },
  async check({ videoId }) {
    const { status } = await oembed(`https://rumble.com/embed/${videoId}/`);
    return status === 200 ? "ok" : status === 404 ? "unavailable" : "unknown";
  },
};
