/**
 * Browser-safe facts about each video provider. Server-only parsing/verification lives in the
 * per-provider adapter files (youtube.ts, dailymotion.ts, …).
 */

export const PROVIDERS = [
  "youtube",
  "dailymotion",
  "rumble",
  "okru",
  "hls",
  "mp4",
] as const;
export type ProviderId = (typeof PROVIDERS)[number];

export type ProviderMeta = {
  id: ProviderId;
  name: string;
  /** iframe: the provider's own player page. video: our <video> element playing a file we're allowed to serve. */
  kind: "iframe" | "video";
  /** What the admin pastes. */
  inputHint: string;
  /** iframe `allow` list, per provider (they don't all need the same permissions). */
  allow?: string;
  /**
   * Whether the page can tell that playback failed. Cross-origin iframes don't report errors to us,
   * so for those we show a "not playing? switch server" prompt instead.
   */
  reportsErrors: boolean;
  /** One line for admins about what the provider's player can and can't do. */
  notes: string;
};

export const PROVIDER_META: Record<ProviderId, ProviderMeta> = {
  youtube: {
    id: "youtube",
    name: "YouTube",
    kind: "iframe",
    inputHint: "youtube.com/watch?v=… or youtu.be/…",
    allow:
      "accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; web-share",
    reportsErrors: false,
    notes: "YouTube's own player. Checked with YouTube oEmbed; uploader shown.",
  },
  dailymotion: {
    id: "dailymotion",
    name: "Dailymotion",
    kind: "iframe",
    inputHint: "dailymotion.com/video/x… or dai.ly/x…",
    allow: "autoplay; fullscreen; picture-in-picture; web-share",
    reportsErrors: false,
    notes:
      "Dailymotion's player. Checked with Dailymotion's API (exists, public, embedding allowed).",
  },
  rumble: {
    id: "rumble",
    name: "Rumble",
    kind: "iframe",
    inputHint: "rumble.com/v…-title.html",
    allow: "autoplay; fullscreen; picture-in-picture",
    reportsErrors: false,
    notes:
      "Rumble's player. Embed address comes from Rumble oEmbed (it differs from the page address).",
  },
  okru: {
    id: "okru",
    name: "OK.ru",
    kind: "iframe",
    inputHint: "ok.ru/video/123456789",
    allow: "autoplay; fullscreen",
    reportsErrors: false,
    notes:
      "OK's embedded player (ok.ru/videoembed). OK has no public lookup API, so only the address format is checked.",
  },
  hls: {
    id: "hls",
    name: "HLS (self-hosted)",
    kind: "video",
    inputHint: "https://your-media-host/…/index.m3u8",
    reportsErrors: true,
    notes:
      "Streamed by Yunhai's own player. Only from hosts listed in SELF_HOSTED_MEDIA_HOSTS.",
  },
  mp4: {
    id: "mp4",
    name: "MP4 (self-hosted)",
    kind: "video",
    inputHint: "https://your-media-host/…/episode.mp4",
    reportsErrors: true,
    notes:
      "Played by the browser's video player. Only from hosts listed in SELF_HOSTED_MEDIA_HOSTS.",
  },
};

/**
 * Yunhai's Dailymotion player (created through the Dailymotion API on our account; the ID is public).
 * Dailymotion refuses embeds on other sites without a player ID.
 */
export const DAILYMOTION_PLAYER_ID =
  process.env.NEXT_PUBLIC_DAILYMOTION_PLAYER_ID || "x1p1xy";

export const dailymotionEmbed = (videoId: string) =>
  `https://geo.dailymotion.com/player/${DAILYMOTION_PLAYER_ID}.html?video=${encodeURIComponent(videoId)}`;

export const isProvider = (v: unknown): v is ProviderId =>
  typeof v === "string" && (PROVIDERS as readonly string[]).includes(v);

/** What the episode page needs to play one server. No admin-only fields. */
export type PlayableSource = {
  id: string;
  provider: ProviderId;
  embedUrl: string;
  label: string;
  language: string;
  quality: string | null;
  uploader: string | null;
  uploaderUrl: string | null;
  isDefault: boolean;
  /** "unavailable" when the provider says the video is gone; "unknown" when it can't be checked. */
  status: "ok" | "unavailable" | "unknown";
};
