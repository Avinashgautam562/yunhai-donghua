import "server-only";
import { fetchJson, str, toUrl, type ProviderAdapter } from "./types";

const ID = /^[A-Za-z0-9_-]{11}$/;

function parse(input: string) {
  const raw = input.trim();
  if (ID.test(raw)) return raw;
  const url = toUrl(raw);
  if (!url) return null;
  const host = url.hostname.replace(/^(www|m)\./, "");
  let id: string | null = null;
  if (host === "youtu.be") id = url.pathname.slice(1);
  else if (host === "youtube.com" || host === "youtube-nocookie.com")
    id =
      url.searchParams.get("v") ??
      url.pathname.match(/^\/(?:embed|shorts|live)\/([^/?#]+)/)?.[1] ??
      null;
  return id && ID.test(id) ? id : null;
}

const oembed = (id: string) =>
  fetchJson(
    `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`,
  );

export const youtube: ProviderAdapter = {
  id: "youtube",
  async resolve(input) {
    const id = parse(input);
    if (!id) return { ok: false, error: "That isn't a YouTube video link." };
    const { status, body } = await oembed(id);
    if (status === 401 || status === 403)
      return {
        ok: false,
        error: "The uploader has turned off embedding for this video.",
      };
    if (status !== 200 || !body)
      return {
        ok: false,
        error:
          "YouTube couldn't find that video (private, removed or wrong link).",
      };
    return {
      ok: true,
      source: {
        videoId: id,
        // privacy-enhanced mode: no YouTube cookies until the viewer presses play
        embedUrl: `https://www.youtube-nocookie.com/embed/${id}?rel=0`,
        title: str(body.title),
        uploader: str(body.author_name),
        uploaderUrl: str(body.author_url),
        thumbnail: `https://img.youtube.com/vi/${id}/mqdefault.jpg`,
      },
    };
  },
  async check({ videoId }) {
    const { status } = await oembed(videoId);
    return status === 200
      ? "ok"
      : status === 401 || status === 403 || status === 404 || status === 400
        ? "unavailable"
        : "unknown";
  },
};
