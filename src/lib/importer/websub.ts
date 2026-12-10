import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { IMPORT_CHANNELS } from "./channels";
import { writeInstant } from "./state";

/**
 * YouTube upload alerts through Google's WebSub hub (PubSubHubbub).
 * The hub calls /api/websub within minutes of an upload on a subscribed channel, so new episodes are picked up
 * without waiting for the daily cron. Subscriptions expire after the lease, so the daily cron renews them.
 */

const HUB = "https://pubsubhubbub.appspot.com/subscribe";
const LEASE_SECONDS = 10 * 86400;

export const topicFor = (channelId: string) =>
  `https://www.youtube.com/xml/feeds/videos.xml?channel_id=${channelId}`;

/** The channel a topic URL belongs to, if it is one of ours. */
export function channelOfTopic(topic: string | null) {
  if (!topic) return null;
  return IMPORT_CHANNELS.find((c) => topicFor(c.id) === topic) ?? null;
}

/** Signing secret shared with the hub, derived from CRON_SECRET so no new setting is needed. */
export function hubSecret(): string | null {
  const s = process.env.CRON_SECRET;
  return s ? createHmac("sha256", s).update("yunhai-websub-v1").digest("hex") : null;
}

/** Public address of the callback: the production site, never localhost (the hub must reach it). */
export function callbackUrl(): string | null {
  const site =
    process.env.NEXT_PUBLIC_SITE_URL ||
    (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : "");
  if (!site || /localhost|127\.0\.0\.1/.test(site)) return null;
  return `${site.replace(/\/$/, "")}/api/websub`;
}

/** Is this POST really from the hub? It signs the body with HMAC-SHA1 of our secret ("sha1=<hex>"). */
export function validSignature(body: string, header: string | null): boolean {
  const secret = hubSecret();
  const m = header?.match(/^sha1=([0-9a-f]{40})$/i);
  if (!secret || !m) return false;
  const want = createHmac("sha1", secret).update(body).digest();
  const got = Buffer.from(m[1], "hex");
  return got.length === want.length && timingSafeEqual(got, want);
}

/** The uploads named in an alert (an Atom feed). Deleted-video alerts carry no yt:videoId and are ignored. */
export function parseAlert(xml: string): { videoId: string; channelId: string }[] {
  const out: { videoId: string; channelId: string }[] = [];
  for (const entry of xml.match(/<entry[\s\S]*?<\/entry>/g) ?? []) {
    const videoId = entry.match(/<yt:videoId>([\w-]{11})<\/yt:videoId>/)?.[1];
    const channelId = entry.match(/<yt:channelId>(UC[\w-]{22})<\/yt:channelId>/)?.[1];
    if (videoId && channelId) out.push({ videoId, channelId });
  }
  return out;
}

/** Ask the hub to (re)subscribe every import channel. The hub confirms each one by calling GET /api/websub. */
export async function subscribeAll(): Promise<{ ok: number; errors: string[] }> {
  const callback = callbackUrl();
  const secret = hubSecret();
  if (!callback || !secret) {
    const error = !secret
      ? "CRON_SECRET is not set."
      : "No public site address (NEXT_PUBLIC_SITE_URL), so YouTube can't reach this copy of the site.";
    await writeInstant({ lastError: error });
    return { ok: 0, errors: [error] };
  }
  const errors: string[] = [];
  let ok = 0;
  for (const ch of IMPORT_CHANNELS) {
    try {
      const res = await fetch(HUB, {
        method: "POST",
        body: new URLSearchParams({
          "hub.callback": callback,
          "hub.topic": topicFor(ch.id),
          "hub.mode": "subscribe",
          "hub.verify": "async",
          "hub.secret": secret,
          "hub.lease_seconds": String(LEASE_SECONDS),
        }),
        signal: AbortSignal.timeout(15000),
      });
      // 202 Accepted: the hub will confirm with a GET to the callback
      if (res.status === 202 || res.status === 204) ok++;
      else errors.push(`${ch.name}: hub answered ${res.status}`);
    } catch (e) {
      errors.push(`${ch.name}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  await writeInstant({
    lastSubscribeAt: new Date().toISOString(),
    lastError: errors.length ? errors.join("; ") : undefined,
  });
  return { ok, errors };
}
