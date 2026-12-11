"use client";

import { createContext, useContext, useState } from "react";
import { useHydrated } from "@/lib/guest-store";
import { setTheatreMode, theatreChoice } from "@/lib/watch-prefs";

type Theatre = { on: boolean; toggle: () => void };
const TheatreContext = createContext<Theatre | null>(null);

/** Theatre mode for the player (null outside a watch page). */
export const useTheatre = () => useContext(TheatreContext);

/** Wide screens (1280px and up) get theatre mode unless this browser chose otherwise. Same breakpoint as `xl:`. */
const WIDE = "(min-width: 1280px)";

/**
 * The watch page's two columns. In theatre mode the player takes the full width and the episode list
 * moves below it. Until the viewer picks, CSS decides (theatre from 1280px), so the layout never jumps on load;
 * a pick is remembered in this browser.
 */
export function WatchLayout({
  main,
  aside,
}: {
  main: React.ReactNode;
  aside: React.ReactNode;
}) {
  const hydrated = useHydrated();
  const [pick, setPick] = useState<boolean | null>(null);
  const chosen = pick ?? (hydrated ? theatreChoice() : null);
  const on = chosen ?? (hydrated ? window.matchMedia(WIDE).matches : false);
  const toggle = () => {
    setTheatreMode(!on);
    setPick(!on);
  };
  const grid =
    chosen === null
      ? "grid gap-8 lg:grid-cols-[1fr_320px] xl:grid-cols-1"
      : chosen
        ? "grid gap-8"
        : "grid gap-8 lg:grid-cols-[1fr_320px]";
  const asideCls =
    chosen === null ? "xl:max-w-[720px]" : chosen ? "lg:max-w-[720px]" : undefined;
  return (
    <TheatreContext value={{ on, toggle }}>
      <div className={grid}>
        <div className="min-w-0">{main}</div>
        <aside className={asideCls}>{aside}</aside>
      </div>
    </TheatreContext>
  );
}
