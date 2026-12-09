import "server-only";
import type { ProviderId } from "./meta";

/** What an adapter learned about a pasted video before it's saved. */
export type Resolved = {
  videoId: string;
  embedUrl: string;
  title: string | null;
  uploader: string | null;
  uploaderUrl: string | null;
  thumbnail: string | null;
  /** Shown to the admin next to the form, e.g. why a check couldn't be done. */
  warning?: string;
};

export type ResolveResult =
  { ok: true; source: Resolved } | { ok: false; error: string };
export type Availability = "ok" | "unavailable" | "unknown";

export type ProviderAdapter = {
  id: ProviderId;
  /** Turn whatever the admin pasted into a checked, embeddable source. */
  resolve(input: string): Promise<ResolveResult>;
  /** Is a saved source still playable? Called at most hourly per source (cached). */
  check(source: { videoId: string; embedUrl: string }): Promise<Availability>;
};

export const UA = "YunhaiBot/1.0 (+episode source check)";

export async function fetchJson(url: string, init?: RequestInit) {
  const res = await fetch(url, {
    ...init,
    headers: { Accept: "application/json", "User-Agent": UA, ...init?.headers },
    signal: AbortSignal.timeout(8000),
  });
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {}
  return { status: res.status, body: body as Record<string, unknown> | null };
}

export const str = (v: unknown) =>
  typeof v === "string" && v.trim() ? v.trim() : null;

/** Parse a URL the admin pasted, adding https:// if they left it off. */
export function toUrl(input: string): URL | null {
  const t = input.trim();
  try {
    return new URL(/^[a-z]+:\/\//i.test(t) ? t : `https://${t}`);
  } catch {
    return null;
  }
}
