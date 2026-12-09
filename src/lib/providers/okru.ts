import "server-only";
import { toUrl, type ProviderAdapter } from "./types";

/**
 * OK.ru (Odnoklassniki). Official embed per OK's developer docs (apiok.ru/en/ext/video):
 * a video at ok.ru/video/<id> (or ok.ru/live/<id>) embeds as https://ok.ru/videoembed/<id>.
 * OK publishes no public lookup/oEmbed API, so we can only check the address format, not
 * whether the video exists. The admin is told this, and viewers get a "switch server" prompt.
 */
const ID = /^\d{6,20}$/;

function parse(input: string) {
  const raw = input.trim();
  if (ID.test(raw)) return raw;
  const url = toUrl(raw);
  if (!url) return null;
  const host = url.hostname.replace(/^(www|m)\./, "");
  if (host !== "ok.ru" && host !== "odnoklassniki.ru") return null;
  const id =
    url.pathname.match(/^\/(?:video|live|videoembed)\/(\d+)\/?$/)?.[1] ?? null;
  return id && ID.test(id) ? id : null;
}

export const okru: ProviderAdapter = {
  id: "okru",
  async resolve(input) {
    const id = parse(input);
    if (!id)
      return {
        ok: false,
        error: "That isn't an OK.ru video link (ok.ru/video/123…).",
      };
    return {
      ok: true,
      source: {
        videoId: id,
        embedUrl: `https://ok.ru/videoembed/${id}`,
        title: null,
        uploader: null,
        uploaderUrl: `https://ok.ru/video/${id}`,
        thumbnail: null,
        warning:
          "OK.ru has no public API, so Yunhai couldn't confirm this video exists or who uploaded it. Open it on ok.ru and check it's an official upload before switching it on.",
      },
    };
  },
  async check() {
    return "unknown";
  },
};
