import { getModelShow } from "@/lib/model/read";

/**
 * Whether /donghua/<slug> exists, and its seasons (URL key → today's page id). Proxy asks this before a /donghua
 * page renders, so a wrong slug or season gets a real 404. Cached on the server and on Vercel's CDN.
 */
export async function GET(_req: Request, ctx: RouteContext<"/api/donghua/[slug]">) {
  const { slug } = await ctx.params;
  let body: { kind: "ok"; seasons: Record<string, number | null> } | { kind: "missing" } | { kind: "unknown" };
  try {
    const show = await getModelShow(slug);
    body = show
      ? { kind: "ok", seasons: Object.fromEntries(show.seasons.map((s) => [s.key, s.pageId])) }
      : { kind: "missing" };
  } catch {
    body = { kind: "unknown" };
  }
  return Response.json(body, {
    headers: {
      "Cache-Control":
        body.kind === "unknown" ? "no-store" : "public, max-age=0, s-maxage=1800, stale-while-revalidate=86400",
    },
  });
}
