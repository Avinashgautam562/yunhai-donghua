import { getShowStatus } from "@/lib/show-status";
import { MODEL_URLS, allPagePaths } from "@/lib/model/paths";

/**
 * Whether /anime/<id> exists, and which episodes play on Yunhai. Proxy asks this before a show or watch
 * page renders, so a missing page gets a real 404. `path` and `seasonPath` are its addresses in the shows model
 * (see PagePaths), where Proxy redirects it. Cached on the server and on Vercel's CDN.
 */
export async function GET(_req: Request, ctx: RouteContext<"/api/exists/[id]">) {
  const { id } = await ctx.params;
  const num = /^\d{1,9}$/.test(id) ? Number(id) : NaN;
  const status = await getShowStatus(num);
  const at = MODEL_URLS && status.kind === "ok" ? (await allPagePaths().catch(() => null))?.[num] : undefined;
  const body = at ? { ...status, path: at.show, seasonPath: at.season } : status;
  return Response.json(body, {
    headers: {
      "Cache-Control":
        status.kind === "unknown"
          ? "no-store"
          : "public, max-age=0, s-maxage=1800, stale-while-revalidate=86400",
    },
  });
}
