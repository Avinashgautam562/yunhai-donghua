import type { MetadataRoute } from "next";
import { getHomeData } from "@/lib/anilist";
import { getSourceIndex } from "@/lib/sources";
import { absoluteUrl } from "@/lib/site";

/**
 * Static pages, show pages, and a watch page for every episode that plays on Yunhai.
 * Built from the cached source index plus the cached homepage lists, so it adds no AniList requests.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const index = await getSourceIndex();
  const home = await getHomeData().catch(() => null);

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
  const showIds = [...new Set([...playable, ...listed])].sort((a, b) => a - b);

  const shows: MetadataRoute.Sitemap = showIds.map((id) => ({
    url: absoluteUrl(`/anime/${id}`),
    changeFrequency: "daily",
    priority: index[id]?.length ? 0.8 : 0.5,
  }));

  const episodes: MetadataRoute.Sitemap = playable.flatMap((id) =>
    index[id].map((e) => ({
      url: absoluteUrl(`/anime/${id}/watch/${e.episode}`),
      changeFrequency: "monthly" as const,
      priority: 0.6,
    })),
  );

  return [...statics, ...shows, ...episodes];
}
