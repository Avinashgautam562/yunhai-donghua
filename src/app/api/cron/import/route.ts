import { revalidateTag } from "next/cache";
import { connection } from "next/server";
import { runImport } from "@/lib/importer";
import { refreshBangumiCore } from "@/lib/importer/local";
import { recheckSources } from "@/lib/importer/recheck";
import { subscribeAll } from "@/lib/importer/websub";
import {
  readSettings,
  updateImports,
  writeLastRecheck,
} from "@/lib/importer/state";
import { SOURCES_TAG } from "@/lib/sources";

// a daily run is ~30 s; the first back-catalogue import of a channel should be run from /admin/import locally
export const maxDuration = 300;

/**
 * Scheduled import (Vercel Cron, daily), then the re-check of existing YouTube servers.
 * Requires CRON_SECRET (sent as "Authorization: Bearer <secret>"); without it the route is off.
 */
export async function GET(req: Request) {
  await connection(); // always run at request time
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`)
    return new Response("Not found", { status: 404 });
  const run = await runImport({ trigger: "cron" });
  // renew the YouTube upload alerts (leases last 10 days; renewing daily keeps them alive)
  const alerts = await subscribeAll().catch((e) => ({
    ok: 0,
    errors: [e instanceof Error ? e.message : String(e)],
  }));
  if (alerts.errors.length) run.errors.push(...alerts.errors.map((e) => `Upload alerts: ${e}`));
  if (process.env.YOUTUBE_API_KEY) {
    // report-only until the admin turns "switch off broken servers" on at /admin/import
    const { recheckApply } = await readSettings();
    const recheck = await recheckSources({ switchOff: recheckApply }).catch((e) => ({
      at: new Date().toISOString(),
      applied: false,
      checked: 0,
      switchedOff: [],
      restored: [],
      regionChanged: [],
      manualProblems: [],
      error: e instanceof Error ? e.message : String(e),
    }));
    const small = await writeLastRecheck(recheck);
    run.recheck = small;
    await updateImports((s) => {
      const last = s.runs.findLast((r) => r.at === run.at);
      if (last)
        last.recheck = {
          ...small,
          switchedOff: small.switchedOff.slice(0, 10),
          restored: small.restored.slice(0, 10),
          regionChanged: small.regionChanged.slice(0, 10),
          manualProblems: small.manualProblems.slice(0, 10),
        };
    });
    if (recheck.switchedOff.length || recheck.restored.length)
      revalidateTag(SOURCES_TAG, { expire: 0 });
  }
  // Yunhai's own show pages: fresh details from Bangumi (episode count, score, poster)
  const bangumi = await refreshBangumiCore().catch((e) => ({
    refreshed: 0,
    linked: 0,
    errors: [e instanceof Error ? e.message : String(e)],
  }));
  if (bangumi.errors.length) run.errors.push(...bangumi.errors);
  const bangumiChanged = bangumi.refreshed > 0 || bangumi.linked > 0;
  if (run.added || bangumiChanged) revalidateTag(SOURCES_TAG, { expire: 0 });
  return Response.json({ ...run, bangumi });
}
