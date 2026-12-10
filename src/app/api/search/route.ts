import { suggest } from "@/lib/search";

/** Suggestions for the search box while typing: GET /api/search?q=… */
export async function GET(req: Request) {
  const q = (new URL(req.url).searchParams.get("q") ?? "").trim().slice(0, 80);
  if (q.length < 2) return Response.json({ results: [] });
  try {
    return Response.json(
      { results: await suggest(q) },
      { headers: { "Cache-Control": "public, max-age=60, s-maxage=600" } },
    );
  } catch {
    return Response.json({ results: [] }, { status: 503 });
  }
}
