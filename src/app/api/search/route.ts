import { suggest } from "@/lib/search";

/** Suggestions for the search box while typing: GET /api/search?q=… */
export async function GET(req: Request) {
  const q = (new URL(req.url).searchParams.get("q") ?? "").trim().slice(0, 80);
  if (q.length < 2) return Response.json({ results: [] });
  try {
    const { results, partial } = await suggest(q);
    // never keep an answer that missed part of the data
    return Response.json(
      { results },
      { headers: { "Cache-Control": partial ? "no-store" : "public, max-age=60, s-maxage=600" } },
    );
  } catch {
    return Response.json({ results: [] }, { status: 503 });
  }
}
