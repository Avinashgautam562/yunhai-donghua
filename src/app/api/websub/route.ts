import { revalidateTag } from "next/cache";
import { after, connection } from "next/server";
import { runImport } from "@/lib/importer";
import { IMPORT_CHANNELS } from "@/lib/importer/channels";
import { markSubscribed, writeInstant } from "@/lib/importer/state";
import {
  channelOfTopic,
  parseAlert,
  validSignature,
} from "@/lib/importer/websub";
import { SOURCES_TAG } from "@/lib/sources";

// one alert imports the newest uploads of one channel: a few seconds, well inside this
export const maxDuration = 120;

/** The hub confirms a subscription: echo the challenge, but only for our own channels. */
export async function GET(req: Request) {
  await connection();
  const q = new URL(req.url).searchParams;
  const mode = q.get("hub.mode");
  const ch = channelOfTopic(q.get("hub.topic"));
  const challenge = q.get("hub.challenge");
  if (!ch || !challenge || (mode !== "subscribe" && mode !== "unsubscribe"))
    return new Response("Not found", { status: 404 });
  if (mode === "subscribe")
    await markSubscribed(ch.id, Number(q.get("hub.lease_seconds")) || 0);
  return new Response(challenge, {
    headers: { "content-type": "text/plain" },
  });
}

/** An upload alert. Answer at once (the hub retries slow answers), then import that channel's newest uploads. */
export async function POST(req: Request) {
  await connection();
  const body = await req.text();
  // a bad signature is ignored without saying so, as the WebSub spec asks
  if (!validSignature(body, req.headers.get("x-hub-signature")))
    return new Response(null, { status: 204 });
  const channels = [
    ...new Set(
      parseAlert(body)
        .map((a) => a.channelId)
        .filter((id) => IMPORT_CHANNELS.some((c) => c.id === id)),
    ),
  ];
  const videos = parseAlert(body).map((a) => a.videoId);
  if (channels.length)
    after(async () => {
      try {
        const run = await runImport({
          channels,
          pages: 1,
          fresh: true,
          trigger: "instant",
        });
        if (run.added) revalidateTag(SOURCES_TAG, { expire: 0 });
        const names = channels
          .map((id) => IMPORT_CHANNELS.find((c) => c.id === id)?.label)
          .join(", ");
        await writeInstant({
          lastAlertAt: new Date().toISOString(),
          lastAlert: `${names}: ${videos.join(", ")} → ${run.added} added, ${run.pending} to review${run.errors.length ? `; ${run.errors.join("; ")}` : ""}`,
        });
      } catch (e) {
        await writeInstant({
          lastAlertAt: new Date().toISOString(),
          lastError: e instanceof Error ? e.message : String(e),
        });
      }
    });
  return new Response(null, { status: 204 });
}
