import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { getSourceIndex, SOURCES_TAG } from "./sources";
import { getLocalShows, isLocalId } from "./local-shows";
import { stored, storedOnly } from "./anilist-store";

/** Countries whose animation Yunhai lists (AniList countryOfOrigin). */
const LISTED = new Set(["CN", "TW"]);

export type ShowStatus =
  /**
   * A page exists; `episodes` are the ones playable on Yunhai. `path` (the show page) and `seasonPath` (where its
   * episodes live) are its addresses in the shows model, added by /api/exists.
   */
  | { kind: "ok"; episodes: number[]; path?: string; seasonPath?: string }
  /** No such show, or not a Chinese one. */
  | { kind: "missing" }
  /** A Yunhai page that moved to AniList's page for the show. */
  | { kind: "moved"; to: number }
  /** AniList didn't answer: let the page decide. */
  | { kind: "unknown" };

/**
 * Whether /anime/<id> should exist. Used by Proxy to send real 404s before the page starts streaming.
 * Cached per id, so AniList sees at most one small request per id per cache period, never one per visitor.
 */
export async function getShowStatus(id: number): Promise<ShowStatus> {
  "use cache";
  cacheTag(SOURCES_TAG);

  if (!Number.isInteger(id) || id <= 0) {
    cacheLife("days");
    return { kind: "missing" };
  }

  if (isLocalId(id)) {
    cacheLife("hours");
    const show = (await getLocalShows()).find((s) => s.id === id);
    if (!show) return { kind: "missing" };
    if (show.movedTo) return { kind: "moved", to: show.movedTo };
    const index = await getSourceIndex();
    return { kind: "ok", episodes: (index[id] ?? []).map((e) => e.episode) };
  }

  const index = await getSourceIndex();
  const episodes = (index[id] ?? []).map((e) => e.episode);

  const country = await anilistCountry(id);
  if (country === "error") {
    // a show with videos on Yunhai is real whatever AniList says right now
    cacheLife("seconds");
    return episodes.length ? { kind: "ok", episodes } : { kind: "unknown" };
  }
  cacheLife("hours");
  // anything with videos on Yunhai keeps its page, even if AniList files it under another country
  if (episodes.length) return { kind: "ok", episodes };
  if (country === null || !LISTED.has(country)) return { kind: "missing" };
  return { kind: "ok", episodes };
}

/**
 * AniList's country of origin for an anime id: null when there's no such anime, "error" when AniList failed and no
 * copy is stored. Uses a stored show page (or a stored answer to this question) before asking AniList.
 */
async function anilistCountry(id: number): Promise<string | null | "error"> {
  const page = await storedOnly<{ countryOfOrigin?: string | null } | null>(`media:${id}`);
  if (page === null) return null;
  if (page && page.countryOfOrigin !== undefined) return page.countryOfOrigin ?? "";
  try {
    return await stored(`country:${id}`, async () => {
      const c = await fetchCountry(id);
      if (c === "error") throw new Error("AniList didn't answer");
      return c;
    });
  } catch {
    return "error";
  }
}

async function fetchCountry(id: number): Promise<string | null | "error"> {
  try {
    const res = await fetch("https://graphql.anilist.co", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "User-Agent": "Yunhai/1.0 (+https://yunhai-donghua.vercel.app)",
      },
      body: JSON.stringify({
        query: "query ($id: Int) { Media(id: $id, type: ANIME) { id countryOfOrigin } }",
        variables: { id },
      }),
      signal: AbortSignal.timeout(8_000),
    });
    // AniList answers a missing id with 404 and a "Not Found." error
    if (res.status === 404) return null;
    if (!res.ok) return "error";
    const json = (await res.json()) as {
      data?: { Media: { countryOfOrigin: string | null } | null };
    };
    if (!json.data) return "error";
    return json.data.Media ? (json.data.Media.countryOfOrigin ?? "") : null;
  } catch {
    return "error";
  }
}
