import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { dailymotion } from "./dailymotion";
import { isProvider, type ProviderId } from "./meta";
import { okru } from "./okru";
import { rumble } from "./rumble";
import { hls, mp4 } from "./selfhosted";
import type { Availability, ProviderAdapter } from "./types";
import { youtube } from "./youtube";

/** One adapter per provider. Each file knows only its own provider. */
export const ADAPTERS: Record<ProviderId, ProviderAdapter> = {
  youtube,
  dailymotion,
  rumble,
  okru,
  hls,
  mp4,
};

export function adapterFor(provider: unknown) {
  return isProvider(provider) ? ADAPTERS[provider] : null;
}

/** Tag on every link check, so the admin can ask for fresh results ("Re-check all links"). */
export const AVAILABILITY_TAG = "availability";

/** Is this saved source still playable? Cached for an hour so providers aren't asked on every page view. */
export async function availability(
  provider: ProviderId,
  videoId: string,
  embedUrl: string,
): Promise<Availability> {
  "use cache";
  cacheLife("hours");
  cacheTag(AVAILABILITY_TAG);
  try {
    return await ADAPTERS[provider].check({ videoId, embedUrl });
  } catch {
    return "unknown";
  }
}

export { allowedMediaHosts } from "./selfhosted";
export type { Availability, Resolved } from "./types";
