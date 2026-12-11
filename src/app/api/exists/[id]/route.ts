import { getShowStatus } from "@/lib/show-status";

/**
 * Whether /anime/<id> exists, and which episodes play on Yunhai. Proxy asks this before a show or watch
 * page renders, so a missing page gets a real 404. Cached on the server and on Vercel's CDN.
 */
export async function GET(_req: Request, ctx: RouteContext<"/api/exists/[id]">) {
  const { id } = await ctx.params;
  const num = /^\d{1,9}$/.test(id) ? Number(id) : NaN;
  const status = await getShowStatus(num);
  return Response.json(status, {
    headers: {
      "Cache-Control":
        status.kind === "unknown"
          ? "no-store"
          : "public, max-age=0, s-maxage=1800, stale-while-revalidate=86400",
    },
  });
}
