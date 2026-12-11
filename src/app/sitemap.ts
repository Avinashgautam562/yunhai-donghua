import type { MetadataRoute } from "next";
import { getHomeData } from "@/lib/anilist";
import { getSourceIndex } from "@/lib/sources";
import { absoluteUrl } from "@/lib/site";
import { MODEL_URLS } from "@/lib/model/paths";
import { defaultSeason, getAllModelShows } from "@/lib/model/read";

/**
 * Static pages, show and season pages, and a watch page for every episode that plays on Yunhai.
 * Shows in the shows model are listed at /donghua/<slug>[/<season>]; any other page keeps /anime/<id>.
 * Built from cached data (source index, homepage lists, shows model), so it adds no AniList requests.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const index = await getSourceIndex();
  const home = await getHomeData().catch(() => null);
  const shows = MODEL_URLS ? await getAllModelShows().catch(() => []) : [];

  const statics: MetadataRoute.Sitemap = [
    { url: absoluteUrl("/"), changeFrequency: "hourly", priority: 1 },
    { url: absoluteUrl("/search"), changeFrequency: "daily", priority: 0.6 },
    { url: absoluteUrl("/terms"), changeFrequency: "yearly", priority: 0.1 },
    { url: absoluteUrl("/privacy"), changeFrequency: "yearly", priority: 0.1 },
  ];

  const playable = Object.keys(index).map(Number);
  // airing and popular shows from the homepage lists have pages too, even before their first video
  const listed = home
    ? [...home.trending, ...home.topRated, ...home.allTime, ...home.fresh, ...home.releasing].map(
        (m) => m.id,
      )
    : [];
  const pageIds = new Set([...playable, ...listed]);

  const paths = new Map<number, string>(); // page id → its season's path
  const model: MetadataRoute.Sitemap = [];
  for (const show of shows) {
    const opens = defaultSeason(show);
    const seasons = show.seasons.filter((s) => s.pageId && pageIds.has(s.pageId));
    for (const s of show.seasons) if (s.pageId) paths.set(s.pageId, `/donghua/${show.slug}/${s.key}`);
    if (!seasons.length) continue;
    model.push({
      url: absoluteUrl(`/donghua/${show.slug}`),
      changeFrequency: "daily",
      priority: seasons.some((s) => index[s.pageId!]?.length) ? 0.8 : 0.5,
    });
    // the season the show page opens on has the show page as its canonical URL
    for (const s of seasons)
      if (s.key !== opens?.key)
        model.push({
          url: absoluteUrl(`/donghua/${show.slug}/${s.key}`),
          changeFrequency: "daily",
          priority: index[s.pageId!]?.length ? 0.7 : 0.4,
        });
  }

  const others: MetadataRoute.Sitemap = [...pageIds]
    .filter((id) => !paths.has(id))
    .sort((a, b) => a - b)
    .map((id) => ({
      url: absoluteUrl(`/anime/${id}`),
      changeFrequency: "daily",
      priority: index[id]?.length ? 0.8 : 0.5,
    }));

  const episodes: MetadataRoute.Sitemap = playable.flatMap((id) =>
    index[id].map((e) => ({
      url: absoluteUrl(paths.has(id) ? `${paths.get(id)}/${e.episode}` : `/anime/${id}/watch/${e.episode}`),
      changeFrequency: "monthly" as const,
      priority: 0.6,
    })),
  );

  return [...statics, ...model, ...others, ...episodes];
}
