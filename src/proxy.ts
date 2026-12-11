import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

import type { ShowStatus } from "@/lib/show-status";

const SHOW_PATH = /^\/anime\/([^/]+)(?:\/watch\/([^/]+))?\/?$/;
/** Answers from /api/exists, kept by this server instance for a while (that route is also CDN-cached). */
const known = new Map<number, { status: ShowStatus; until: number }>();
const KEEP_MS = 10 * 60_000;

async function showStatus(origin: string, id: number): Promise<ShowStatus> {
  const hit = known.get(id);
  if (hit && hit.until > Date.now()) return hit.status;
  try {
    const res = await fetch(`${origin}/api/exists/${id}`, {
      signal: AbortSignal.timeout(6_000),
    });
    if (!res.ok) return { kind: "unknown" };
    const status = (await res.json()) as ShowStatus;
    if (status.kind !== "unknown") {
      if (known.size > 5_000) known.clear();
      known.set(id, { status, until: Date.now() + KEEP_MS });
    }
    return status;
  } catch {
    return { kind: "unknown" };
  }
}

/**
 * Rewrites to a path no route matches, so Next.js renders app/not-found.tsx with a 404. (Rewriting to a real
 * page keeps that page's 200 in production: a prerendered page ignores the status given here.)
 */
const notFound = (request: NextRequest) =>
  NextResponse.rewrite(new URL("/_not-on-yunhai", request.url), { status: 404 });

/**
 * Show and watch pages stream (Cache Components), so a notFound() inside them can't change the 200 status.
 * Missing shows, non-Chinese AniList entries and episodes not on Yunhai are answered here instead, with a real 404.
 */
async function checkShowPath(request: NextRequest): Promise<NextResponse | null> {
  const m = SHOW_PATH.exec(request.nextUrl.pathname);
  if (!m) return null;
  const [, rawId, rawEp] = m;
  if (!/^\d{1,9}$/.test(rawId)) return notFound(request);
  if (rawEp !== undefined && !/^\d{1,5}$/.test(rawEp)) return notFound(request);
  const id = Number(rawId);
  const status = await showStatus(request.nextUrl.origin, id);
  switch (status.kind) {
    case "missing":
      return notFound(request);
    case "moved": {
      const to = request.nextUrl.clone();
      to.pathname = rawEp ? `/anime/${status.to}/watch/${rawEp}` : `/anime/${status.to}`;
      return NextResponse.redirect(to, 308);
    }
    case "ok": {
      if (rawEp !== undefined && !status.episodes.includes(Number(rawEp)))
        return notFound(request);
      // the page lives in the shows model now: send it (and search engines) to its own address
      if (!status.path || !status.seasonPath) return null;
      const to = request.nextUrl.clone();
      to.pathname = rawEp ? `${status.seasonPath}/${rawEp}` : status.path;
      return NextResponse.redirect(to, 308);
    }
    default:
      // AniList didn't answer: let the page render as before
      return null;
  }
}

// ── /donghua/<slug>[/<season>[/<episode>]] (data model step 4) ──

const DONGHUA_PATH = /^\/donghua\/([^/]+)(?:\/([^/]+)(?:\/([^/]+))?)?\/?$/;
type DonghuaStatus = { kind: "ok"; seasons: Record<string, number | null> } | { kind: "missing" } | { kind: "unknown" };
const knownShows = new Map<string, { status: DonghuaStatus; until: number }>();

async function donghuaStatus(origin: string, slug: string): Promise<DonghuaStatus> {
  const hit = knownShows.get(slug);
  if (hit && hit.until > Date.now()) return hit.status;
  try {
    const res = await fetch(`${origin}/api/donghua/${slug}`, { signal: AbortSignal.timeout(6_000) });
    if (!res.ok) return { kind: "unknown" };
    const status = (await res.json()) as DonghuaStatus;
    if (status.kind !== "unknown") {
      if (knownShows.size > 5_000) knownShows.clear();
      knownShows.set(slug, { status, until: Date.now() + KEEP_MS });
    }
    return status;
  } catch {
    return { kind: "unknown" };
  }
}

/** Same as checkShowPath, for the show's own URLs: a wrong slug, season or episode is a real 404. */
async function checkDonghuaPath(request: NextRequest): Promise<NextResponse | null> {
  const m = DONGHUA_PATH.exec(request.nextUrl.pathname);
  if (!m) return null;
  const [, slug, season, ep] = m;
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) || slug.length > 80) return notFound(request);
  if (season !== undefined && !/^[a-z0-9-]{1,20}$/.test(season)) return notFound(request);
  if (ep !== undefined && !/^\d{1,5}$/.test(ep)) return notFound(request);
  const status = await donghuaStatus(request.nextUrl.origin, slug);
  if (status.kind === "missing") return notFound(request);
  if (status.kind !== "ok" || season === undefined) return null;
  if (!Object.hasOwn(status.seasons, season)) return notFound(request);
  const page = status.seasons[season];
  if (ep === undefined || page == null) return page == null ? notFound(request) : null;
  // the episode must play on Yunhai, as on /anime/<id>/watch/<ep>
  const show = await showStatus(request.nextUrl.origin, page);
  if (show.kind === "ok" && !show.episodes.includes(Number(ep))) return notFound(request);
  return null;
}

export async function proxy(request: NextRequest) {
  const early = (await checkShowPath(request)) ?? (await checkDonghuaPath(request));
  if (early) return early;
  return refreshSession(request);
}

/** Keeps the Supabase session fresh: refreshes the access token and writes the new cookies. */
async function refreshSession(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return NextResponse.next();

  // Skip the auth round-trip for visitors who have never signed in.
  if (!request.cookies.getAll().some((c) => c.name.startsWith("sb-")))
    return NextResponse.next();

  let response = NextResponse.next({ request });
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(toSet, headers) {
        for (const { name, value } of toSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of toSet)
          response.cookies.set(name, value, options);
        for (const [k, v] of Object.entries(headers))
          response.headers.set(k, v);
      },
    },
  });
  await supabase.auth.getClaims();
  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
