import "server-only";
import { mapLimit } from "../admin-data";

/**
 * YouTube Data API v3 videos.list: up to 50 videos per call, 1 quota unit per call.
 * Used before a video becomes a server and by the daily re-check. Nothing here is stored except what
 * episode_sources keeps (made-for-kids, region lists, title), and that is refreshed every day.
 */

export type VideoInfo = {
  id: string;
  channelId: string;
  title: string;
  channelTitle: string;
  /** Seconds; null for an upcoming premiere or a live stream. */
  durationSec: number | null;
  privacy: "public" | "unlisted" | "private" | string;
  uploadStatus: string;
  embeddable: boolean;
  madeForKids: boolean;
  /** Only these countries may watch (null = no allow-list). An empty list means blocked everywhere. */
  regionAllowed: string[] | null;
  /** These countries may not watch (null = none). */
  regionBlocked: string[] | null;
};

type ApiVideo = {
  id: string;
  snippet?: { channelId: string; title: string; channelTitle: string };
  contentDetails?: {
    duration?: string;
    regionRestriction?: { allowed?: string[]; blocked?: string[] };
  };
  status?: {
    privacyStatus: string;
    uploadStatus: string;
    embeddable: boolean;
    madeForKids?: boolean;
  };
};

/** "PT1H2M3S" → 3723; "P0D" (live) or missing → null. */
export function isoSeconds(d: string | undefined): number | null {
  const m = d?.match(/^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  if (!m) return null;
  const s =
    +(m[1] ?? 0) * 86400 +
    +(m[2] ?? 0) * 3600 +
    +(m[3] ?? 0) * 60 +
    +(m[4] ?? 0);
  return s > 0 ? s : null;
}

/** Details for these ids. A video missing from the map is deleted, private or otherwise not visible. */
export async function videoDetails(
  ids: string[],
): Promise<Map<string, VideoInfo>> {
  const key = process.env.YOUTUBE_API_KEY;
  if (!key) throw new Error("YOUTUBE_API_KEY is not set");
  const out = new Map<string, VideoInfo>();
  const unique = [...new Set(ids)];
  const chunks: string[][] = [];
  for (let i = 0; i < unique.length; i += 50)
    chunks.push(unique.slice(i, i + 50));
  // a few requests at a time: the daily re-check asks about thousands of videos
  await mapLimit(chunks, 4, async (chunk) => {
    const url = new URL("https://www.googleapis.com/youtube/v3/videos");
    url.search = new URLSearchParams({
      part: "snippet,contentDetails,status",
      id: chunk.join(","),
      maxResults: "50",
      key,
    }).toString();
    const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
    const body = (await res.json()) as {
      items?: ApiVideo[];
      error?: { message: string };
    };
    if (!res.ok)
      throw new Error(
        `YouTube API videos: ${body.error?.message ?? res.status}`,
      );
    for (const v of body.items ?? []) {
      if (!v.snippet || !v.status) continue;
      const r = v.contentDetails?.regionRestriction;
      out.set(v.id, {
        id: v.id,
        channelId: v.snippet.channelId,
        title: v.snippet.title,
        channelTitle: v.snippet.channelTitle,
        durationSec: isoSeconds(v.contentDetails?.duration),
        privacy: v.status.privacyStatus,
        uploadStatus: v.status.uploadStatus,
        embeddable: v.status.embeddable,
        madeForKids: Boolean(v.status.madeForKids),
        regionAllowed: r?.allowed ? [...r.allowed].sort() : null,
        regionBlocked: r?.blocked ? [...r.blocked].sort() : null,
      });
    }
  });
  return out;
}

/**
 * Can this video be offered as a server right now? Discovering it is never enough.
 * "wait": try again later (private, processing, embedding off, blocked everywhere, premiere not started).
 * "review": playable, but a person should decide (unlisted).
 * Made-for-kids videos are allowed: the player is youtube-nocookie and the site adds no tracking.
 */
export function playability(
  v: VideoInfo | undefined,
): { ok: true } | { ok: false; action: "wait" | "review"; reason: string } {
  if (!v)
    return {
      ok: false,
      action: "wait",
      reason: "Deleted, private or not visible on YouTube",
    };
  if (v.privacy === "private")
    return { ok: false, action: "wait", reason: "Private on YouTube" };
  if (v.uploadStatus !== "processed" && v.uploadStatus !== "uploaded")
    return {
      ok: false,
      action: "wait",
      reason: `YouTube upload status: ${v.uploadStatus}`,
    };
  if (!v.embeddable)
    return {
      ok: false,
      action: "wait",
      reason: "The channel has turned off embedding",
    };
  if (v.regionAllowed && v.regionAllowed.length === 0)
    return { ok: false, action: "wait", reason: "Blocked in every country" };
  if (v.durationSec == null)
    return {
      ok: false,
      action: "wait",
      reason: "Premiere or live stream: not playable yet",
    };
  if (v.privacy === "unlisted")
    return {
      ok: false,
      action: "review",
      reason: "Unlisted on YouTube: check the channel meant to share it",
    };
  return { ok: true };
}

/** "Blocked in JP, KR, US" / "Only in 12 countries" / null when it plays everywhere. */
export function regionNote(v: {
  regionAllowed: string[] | null;
  regionBlocked: string[] | null;
}): string | null {
  if (v.regionAllowed)
    return v.regionAllowed.length <= 8
      ? `Only in ${v.regionAllowed.join(", ")}`
      : `Only in ${v.regionAllowed.length} countries`;
  if (v.regionBlocked?.length)
    return v.regionBlocked.length <= 8
      ? `Blocked in ${v.regionBlocked.join(", ")}`
      : `Blocked in ${v.regionBlocked.length} countries`;
  return null;
}
