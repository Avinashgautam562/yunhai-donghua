/**
 * Where a show's page and its episodes live. `paths` maps a page id (AniList id, or Yunhai's own 9000001+) to its
 * place in the shows model: `show` is the page to link to (/donghua/<slug> for the season the show page opens on,
 * else /donghua/<slug>/<season>), `season` is where its episodes live (/donghua/<slug>/<season>/<ep>). It comes from
 * pagePaths() on the server. A page id it doesn't list keeps /anime/<id>. Safe to use in the browser.
 */
export type PagePaths = Record<number, { show: string; season: string }>;

export const showHref = (id: number, paths?: PagePaths) => paths?.[id]?.show ?? `/anime/${id}`;

export const watchHref = (id: number, episode: number, paths?: PagePaths) =>
  paths?.[id] ? `${paths[id].season}/${episode}` : `/anime/${id}/watch/${episode}`;
