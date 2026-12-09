import "server-only";
import { UA, type ProviderAdapter, type ResolveResult } from "./types";

/**
 * Self-hosted HLS / MP4: files Yunhai is allowed to serve. Only hosts listed in
 * SELF_HOSTED_MEDIA_HOSTS (comma-separated, e.g. "media.yunhai.example,cdn.yunhai.example") are accepted,
 * so the admin panel can't be used to point the player at someone else's files.
 */
export function allowedMediaHosts() {
  return (process.env.SELF_HOSTED_MEDIA_HOSTS ?? "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
}

function checkUrl(
  input: string,
  ext: RegExp,
): { ok: true; url: URL } | { ok: false; error: string } {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return { ok: false, error: "Paste the full https:// address of the file." };
  }
  if (url.protocol !== "https:")
    return { ok: false, error: "The file must be served over https://." };
  const hosts = allowedMediaHosts();
  if (!hosts.length)
    return {
      ok: false,
      error:
        "Self-hosted video is off. Add your media host to SELF_HOSTED_MEDIA_HOSTS in the server settings.",
    };
  if (!hosts.includes(url.hostname.toLowerCase()))
    return {
      ok: false,
      error: `${url.hostname} isn't one of your media hosts (${hosts.join(", ")}).`,
    };
  if (!ext.test(url.pathname))
    return {
      ok: false,
      error: "That address doesn't look like the right kind of file.",
    };
  return { ok: true, url };
}

async function probe(url: string, range: boolean) {
  return fetch(url, {
    headers: {
      "User-Agent": UA,
      // ask like a browser on this site would, so the host's CORS answer is the one viewers will get
      Origin: (
        process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3100"
      ).replace(/\/$/, ""),
      ...(range ? { Range: "bytes=0-1023" } : {}),
    },
    signal: AbortSignal.timeout(8000),
    cache: "no-store",
  });
}

function make(kind: "hls" | "mp4"): ProviderAdapter {
  const ext = kind === "hls" ? /\.m3u8$/i : /\.mp4$/i;
  return {
    id: kind,
    async resolve(input): Promise<ResolveResult> {
      const c = checkUrl(input, ext);
      if (!c.ok) return c;
      let res: Response;
      try {
        res = await probe(c.url.href, kind === "mp4");
      } catch {
        return {
          ok: false,
          error:
            "Couldn't reach that file. Check the address and that the host is up.",
        };
      }
      if (!res.ok)
        return {
          ok: false,
          error: `The media host answered ${res.status} for that file.`,
        };
      const type = res.headers.get("content-type") ?? "";
      if (kind === "hls") {
        const text = (await res.text()).slice(0, 2000);
        if (!text.startsWith("#EXTM3U"))
          return {
            ok: false,
            error: "That file isn't an HLS playlist (#EXTM3U).",
          };
      } else if (!/^video\/|application\/octet-stream/.test(type)) {
        return {
          ok: false,
          error: `The host says that file is "${type || "unknown"}", not a video.`,
        };
      }
      // the browser fetches the media directly, so the host must allow this site via CORS
      const cors = res.headers.get("access-control-allow-origin");
      return {
        ok: true,
        source: {
          videoId: c.url.href,
          embedUrl: c.url.href,
          title: null,
          uploader: null,
          uploaderUrl: null,
          thumbnail: null,
          warning:
            kind === "hls" && !cors
              ? "The media host didn't send an Access-Control-Allow-Origin header. HLS needs CORS enabled for this site or it won't play in Chrome/Firefox."
              : undefined,
        },
      };
    },
    async check({ embedUrl }) {
      try {
        const res = await probe(embedUrl, kind === "mp4");
        return res.ok
          ? "ok"
          : res.status === 404 || res.status === 410 || res.status === 403
            ? "unavailable"
            : "unknown";
      } catch {
        return "unknown";
      }
    },
  };
}

export const hls = make("hls");
export const mp4 = make("mp4");
