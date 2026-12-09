import { revalidateTag } from "next/cache";
import { connection } from "next/server";
import { runImport } from "@/lib/importer";
import { SOURCES_TAG } from "@/lib/sources";

/**
 * Scheduled import, e.g. a Vercel Cron job calling this every few hours.
 * Requires CRON_SECRET (sent as "Authorization: Bearer <secret>"); without it the route is off.
 */
export async function GET(req: Request) {
  await connection(); // always run at request time
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`)
    return new Response("Not found", { status: 404 });
  const run = await runImport();
  if (run.added) revalidateTag(SOURCES_TAG, { expire: 0 });
  return Response.json(run);
}
