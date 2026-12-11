import "server-only";
import webpush from "web-push";
import { getMediaBatch } from "./anilist";
import { mapLimit } from "./admin-data";
import { adminDb, sourcesAdminEnabled } from "./sources";
import { watchHref } from "./links";
import { pagePaths } from "./model/paths";

/**
 * "Notify me" browser notifications (Web Push). A browser subscription follows shows; when the importer
 * or an admin adds a recent episode, each follower gets one notification. No account, no personal data:
 * the push service's endpoint URL and its two encryption keys are all that's stored.
 */

const PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "";
const PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY ?? "";
const SUBJECT =
  process.env.VAPID_SUBJECT ?? "https://yunhai-donghua.vercel.app";

export const pushEnabled = Boolean(
  sourcesAdminEnabled && PUBLIC_KEY && PRIVATE_KEY,
);

let configured = false;
function configure() {
  if (!configured) {
    webpush.setVapidDetails(SUBJECT, PUBLIC_KEY, PRIVATE_KEY);
    configured = true;
  }
}

/** Only real browser push services (Chrome/Edge/Firefox/Safari/Windows), never an arbitrary URL. */
const PUSH_HOSTS = [
  "fcm.googleapis.com",
  "android.googleapis.com",
  "updates.push.services.mozilla.com",
  "push.services.mozilla.com",
  "web.push.apple.com",
  "notify.windows.com",
];

export type BrowserSubscription = {
  endpoint: string;
  keys: { p256dh: string; auth: string };
};

export function validSubscription(v: unknown): BrowserSubscription | null {
  if (!v || typeof v !== "object") return null;
  const s = v as Record<string, unknown>;
  const keys = (s.keys ?? {}) as Record<string, unknown>;
  if (
    typeof s.endpoint !== "string" ||
    typeof keys.p256dh !== "string" ||
    typeof keys.auth !== "string"
  )
    return null;
  if (s.endpoint.length > 1000 || keys.p256dh.length > 200 || keys.auth.length > 100)
    return null;
  let url: URL;
  try {
    url = new URL(s.endpoint);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  const host = url.hostname;
  if (!PUSH_HOSTS.some((h) => host === h || host.endsWith(`.${h}`)))
    return null;
  return {
    endpoint: s.endpoint,
    keys: { p256dh: keys.p256dh, auth: keys.auth },
  };
}

const MAX_FOLLOWS = 300;

async function subscriptionId(sub: BrowserSubscription, create: boolean) {
  const db = adminDb();
  if (create) {
    const { data, error } = await db
      .from("push_subscriptions")
      .upsert(
        { endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth },
        { onConflict: "endpoint" },
      )
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    return data.id as string;
  }
  const { data } = await db
    .from("push_subscriptions")
    .select("id")
    .eq("endpoint", sub.endpoint)
    .maybeSingle();
  return (data?.id as string | undefined) ?? null;
}

/** The shows this browser follows. */
export async function followsOf(sub: BrowserSubscription): Promise<number[]> {
  const id = await subscriptionId(sub, false);
  if (!id) return [];
  const { data } = await adminDb()
    .from("push_follows")
    .select("media_id")
    .eq("subscription_id", id);
  return (data ?? []).map((r: { media_id: number }) => r.media_id);
}

/** Follow or stop following one show. Returns the browser's follows afterwards. */
export async function setFollow(
  sub: BrowserSubscription,
  mediaId: number,
  on: boolean,
): Promise<number[]> {
  const db = adminDb();
  const id = await subscriptionId(sub, on);
  if (!id) return [];
  if (on) {
    const { count } = await db
      .from("push_follows")
      .select("media_id", { count: "exact", head: true })
      .eq("subscription_id", id);
    if ((count ?? 0) >= MAX_FOLLOWS)
      throw new Error(`You can follow up to ${MAX_FOLLOWS} shows.`);
    const { error } = await db
      .from("push_follows")
      .upsert({ subscription_id: id, media_id: mediaId });
    if (error) throw new Error(error.message);
  } else {
    await db
      .from("push_follows")
      .delete()
      .eq("subscription_id", id)
      .eq("media_id", mediaId);
  }
  return followsOf(sub);
}

/** Only episodes uploaded in the last few days are news; approving a back catalogue notifies nobody. */
const RECENT_DAYS = 3;

export type NewEpisode = {
  mediaId: number;
  episode: number;
  publishedAt: string | null;
};

/**
 * Tell followers about newly added episodes: one notification per show (its newest new episode),
 * never twice for the same episode. Returns how many notifications were sent.
 */
export async function notifyNewEpisodes(added: NewEpisode[]): Promise<number> {
  if (!pushEnabled || !added.length) return 0;
  const cutoff = Date.now() - RECENT_DAYS * 86400_000;
  const newest = new Map<number, number>();
  for (const a of added) {
    const t = a.publishedAt ? Date.parse(a.publishedAt) : NaN;
    if (!(t >= cutoff)) continue;
    newest.set(a.mediaId, Math.max(newest.get(a.mediaId) ?? 0, a.episode));
  }
  if (!newest.size) return 0;
  configure();
  const db = adminDb();
  const media = new Map(
    (await getMediaBatch([...newest.keys()]).catch(() => [])).map((m) => [
      m.id,
      m,
    ]),
  );
  let sent = 0;
  for (const [mediaId, episode] of newest) {
    // claim the episode first: a second run adding it again finds the row and skips
    const { error: claimed } = await db
      .from("push_sent")
      .insert({ media_id: mediaId, episode });
    if (claimed) continue; // already announced (or the table is missing)
    const { data: rows } = await db
      .from("push_follows")
      .select("push_subscriptions(id,endpoint,p256dh,auth)")
      .eq("media_id", mediaId);
    const subs = (rows ?? [])
      .map(
        (r) =>
          (r as unknown as {
            push_subscriptions: {
              id: string;
              endpoint: string;
              p256dh: string;
              auth: string;
            } | null;
          }).push_subscriptions,
      )
      .filter((s): s is NonNullable<typeof s> => !!s);
    if (!subs.length) continue;
    const m = media.get(mediaId);
    const title =
      m?.title.english ?? m?.title.romaji ?? m?.title.native ?? "A show you follow";
    const payload = JSON.stringify({
      title: `Episode ${episode} is out`,
      body: `${title} · free on Yunhai now`,
      url: watchHref(mediaId, episode, await pagePaths([mediaId])),
      icon: m?.coverImage?.large ?? null,
      tag: `yunhai-${mediaId}`,
    });
    const gone: string[] = [];
    let ok = 0;
    await mapLimit(subs, 10, async (s) => {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          payload,
          { TTL: 86400, urgency: "normal" },
        );
        ok++;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        // the browser unsubscribed or the subscription expired: forget it
        if (code === 404 || code === 410) gone.push(s.id);
      }
    });
    if (gone.length)
      await db.from("push_subscriptions").delete().in("id", gone);
    await db
      .from("push_sent")
      .update({ recipients: ok })
      .eq("media_id", mediaId)
      .eq("episode", episode);
    sent += ok;
  }
  return sent;
}
