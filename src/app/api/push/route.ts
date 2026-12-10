import { followsOf, pushEnabled, setFollow, validSubscription } from "@/lib/push";

/**
 * "Notify me": POST { action: "list" | "follow" | "unfollow", subscription, mediaId? }.
 * The subscription is the browser's own push subscription; it's the only key to its follows.
 */
export async function POST(req: Request) {
  if (!pushEnabled)
    return Response.json({ error: "Notifications aren't set up yet." }, { status: 503 });
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Bad request" }, { status: 400 });
  }
  const sub = validSubscription(body.subscription);
  if (!sub) return Response.json({ error: "Bad subscription" }, { status: 400 });
  try {
    if (body.action === "list")
      return Response.json({ follows: await followsOf(sub) });
    const mediaId = Number(body.mediaId);
    if (!Number.isInteger(mediaId) || mediaId <= 0 || mediaId > 10_000_000)
      return Response.json({ error: "Bad show" }, { status: 400 });
    if (body.action !== "follow" && body.action !== "unfollow")
      return Response.json({ error: "Bad action" }, { status: 400 });
    return Response.json({
      follows: await setFollow(sub, mediaId, body.action === "follow"),
    });
  } catch (e) {
    return Response.json(
      { error: e instanceof Error ? e.message : "Something went wrong" },
      { status: 500 },
    );
  }
}
