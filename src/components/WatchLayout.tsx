"use client";

import { createContext, useContext, useState } from "react";
import { useHydrated } from "@/lib/guest-store";
import { setTheatreMode, theatreMode } from "@/lib/watch-prefs";

type Theatre = { on: boolean; toggle: () => void };
const TheatreContext = createContext<Theatre | null>(null);

/** Theatre mode for the player (null outside a watch page). */
export const useTheatre = () => useContext(TheatreContext);

/**
 * The watch page's two columns. In theatre mode the player takes the full width and the episode list
 * moves below it. The choice is remembered in this browser.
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
  const on = pick ?? (hydrated ? theatreMode() : false);
  const toggle = () => {
    setTheatreMode(!on);
    setPick(!on);
  };
  return (
    <TheatreContext value={{ on, toggle }}>
      <div
        className={
          on ? "grid gap-8" : "grid gap-8 lg:grid-cols-[1fr_320px]"
        }
      >
        <div className="min-w-0">{main}</div>
        <aside className={on ? "lg:max-w-[720px]" : undefined}>{aside}</aside>
      </div>
    </TheatreContext>
  );
}
