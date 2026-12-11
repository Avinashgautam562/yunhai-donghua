/**
 * Where a show's page and its episodes live. `paths` maps a page id (AniList id, or Yunhai's own 9000001+) to its
 * season under /donghua/<slug>/<season>; it comes from pagePaths() on the server. A page id it doesn't list keeps
 * /anime/<id>. Safe to use in the browser.
 */
export type PagePaths = Record<number, string>;

export const showHref = (id: number, paths?: PagePaths) => paths?.[id] ?? `/anime/${id}`;

export const watchHref = (id: number, episode: number, paths?: PagePaths) =>
  paths?.[id] ? `${paths[id]}/${episode}` : `/anime/${id}/watch/${episode}`;
