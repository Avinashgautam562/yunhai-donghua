import { getMediaBatch } from "@/lib/anilist";
import { titleOf } from "@/lib/format";
import { getLatestEpisodes } from "@/lib/sources";

/** The header bell: newest episode on Yunhai of each followed show. GET /api/bell?ids=1,2,3 */
export async function GET(req: Request) {
  const ids = [
    ...new Set(
      (new URL(req.url).searchParams.get("ids") ?? "")
        .split(",")
        .map(Number)
        .filter((n) => Number.isInteger(n) && n > 0 && n <= 10_000_000),
    ),
  ]
    .sort((a, b) => a - b)
    .slice(0, 100);
  if (!ids.length) return Response.json({ shows: [] });
  try {
    const [latest, media] = await Promise.all([
      getLatestEpisodes(ids),
      getMediaBatch(ids).catch(() => []),
    ]);
    const byId = new Map(media.map((m) => [m.id, m]));
    const shows = ids
      .map((id) => {
        const m = byId.get(id);
        return {
          id,
          title: m ? titleOf(m) : `Show ${id}`,
          cover: m?.coverImage.large ?? null,
          latest: latest[id] ?? null,
          nextAiring: m?.nextAiringEpisode ?? null,
        };
      })
      .sort((a, b) => (b.latest?.addedAt ?? "").localeCompare(a.latest?.addedAt ?? ""));
    return Response.json({ shows }, { headers: { "Cache-Control": "private, max-age=60" } });
  } catch {
    return Response.json({ shows: [] }, { status: 503 });
  }
}
