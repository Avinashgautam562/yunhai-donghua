import "server-only";
import { fetchJson, str, toUrl, type ProviderAdapter } from "./types";

// Dailymotion video ids are "x" followed by letters/digits, e.g. x8ggadm.
const ID = /^x[a-z0-9]{3,12}$/i;
const FIELDS =
  "id,title,owner.screenname,owner.url,allow_embed,embed_url,private,status,thumbnail_360_url";

function parse(input: string) {
  const raw = input.trim();
  if (ID.test(raw)) return raw;
  const url = toUrl(raw);
  if (!url) return null;
  const host = url.hostname.replace(/^www\./, "");
  let id: string | null = null;
  if (host === "dai.ly") id = url.pathname.slice(1);
  else if (host === "dailymotion.com")
    id = url.pathname.match(/^\/(?:embed\/)?video\/([^/_?#]+)/)?.[1] ?? null;
  else if (host === "geo.dailymotion.com") id = url.searchParams.get("video");
  return id && ID.test(id) ? id : null;
}

/** Dailymotion's public Data API (no key needed for public videos). */
const lookup = (id: string) =>
  fetchJson(`https://api.dailymotion.com/video/${id}?fields=${FIELDS}`);

export const dailymotion: ProviderAdapter = {
  id: "dailymotion",
  async resolve(input) {
    const id = parse(input);
    if (!id)
      return { ok: false, error: "That isn't a Dailymotion video link." };
    const { status, body } = await lookup(id);
    if (status === 404 || status === 403)
      return {
        ok: false,
        error: "Dailymotion says this video doesn't exist or was removed.",
      };
    if (status !== 200 || !body)
      return {
        ok: false,
        error: "Couldn't reach Dailymotion. Try again in a minute.",
      };
    if (body.private === true)
      return { ok: false, error: "This Dailymotion video is private." };
    if (body.status !== "published")
      return {
        ok: false,
        error: `This Dailymotion video isn't published (status: ${body.status}).`,
      };
    if (body.allow_embed !== true)
      return {
        ok: false,
        error: "The owner has turned off embedding for this Dailymotion video.",
      };
    const embed = str(body.embed_url);
    // the API reports the official player address; only accept Dailymotion's own player host
    const embedUrl =
      embed && toUrl(embed)?.hostname === "geo.dailymotion.com"
        ? embed
        : `https://geo.dailymotion.com/player.html?video=${id}`;
    return {
      ok: true,
      source: {
        videoId: id,
        embedUrl,
        title: str(body.title),
        uploader: str(body["owner.screenname"]),
        uploaderUrl: str(body["owner.url"]),
        thumbnail: str(body.thumbnail_360_url),
      },
    };
  },
  async check({ videoId }) {
    const { status, body } = await lookup(videoId);
    if (status === 404 || status === 403) return "unavailable";
    if (status !== 200 || !body) return "unknown";
    return body.allow_embed === true &&
      body.private !== true &&
      body.status === "published"
      ? "ok"
      : "unavailable";
  },
};
