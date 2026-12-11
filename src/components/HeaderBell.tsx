"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useHydrated } from "@/lib/guest-store";
import { FOLLOWS_EVENT, localFollows, pushSupport, syncFollows } from "@/lib/push-client";
import { Countdown, TimeAgo } from "./time";

type BellShow = {
  id: number;
  title: string;
  cover: string | null;
  latest: { episode: number; addedAt: string } | null;
  nextAiring: { episode: number; airingAt: number } | null;
};

const SEEN_KEY = "yunhai:bell-seen:v1";

function readSeen() {
  try {
    const v = localStorage.getItem(SEEN_KEY);
    if (v) return v;
  } catch {}
  // first time: only the last 3 days count as new
  return new Date(Date.now() - 3 * 86400_000).toISOString();
}

/** The header bell: new episodes of the shows this browser follows (🔔 "Notify me" on a show page). */
export function HeaderBell() {
  const hydrated = useHydrated();
  const [open, setOpen] = useState(false);
  const [shows, setShows] = useState<BellShow[] | null>(null);
  // read on the client only; nothing depends on it until the list has loaded
  const [seen, setSeen] = useState(() => (typeof window === "undefined" ? "" : readSeen()));
  const wrapRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async (ids: number[]) => {
    if (!ids.length) return setShows([]);
    try {
      const res = await fetch(`/api/bell?ids=${ids.join(",")}`);
      const d = (await res.json()) as { shows?: BellShow[] };
      setShows(d.shows ?? []);
    } catch {
      setShows((s) => s ?? []);
    }
  }, []);

  useEffect(() => {
    let live = true;
    syncFollows().then((ids) => {
      if (live) load(ids);
    });
    // follows changed on this page (the Notify button), or another tab came back into view
    const refresh = () => load(localFollows());
    const onVisible = () => document.visibilityState === "visible" && refresh();
    window.addEventListener(FOLLOWS_EVENT, refresh);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      live = false;
      window.removeEventListener(FOLLOWS_EVENT, refresh);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  });

  const unread = (shows ?? []).filter((s) => s.latest && seen && s.latest.addedAt > seen).length;

  // the "new" marks stay while the panel is open; they clear when it closes
  function close() {
    setOpen(false);
    const now = new Date().toISOString();
    try {
      localStorage.setItem(SEEN_KEY, now);
    } catch {}
    setSeen(now);
  }

  const support = hydrated ? pushSupport() : "ok";

  return (
    <div ref={wrapRef}>
      <button
        onClick={() => (open ? close() : setOpen(true))}
        aria-label={unread ? `Notifications: ${unread} new` : "Notifications"}
        aria-expanded={open}
        aria-haspopup="dialog"
        className="relative grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/10 bg-white/[0.04] text-mist transition hover:bg-white/10 hover:text-white"
      >
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
          <path
            d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8M10.3 21a1.9 1.9 0 0 0 3.4 0"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        {unread > 0 && (
          <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-cinnabar px-1 text-[10px] font-bold text-white">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Notifications"
          className="absolute right-0 top-full z-50 bg-ink/95 mt-2 w-[min(380px,calc(100vw-24px))] overflow-hidden rounded-2xl border border-white/10 shadow-2xl"
        >
          <div className="flex items-center justify-between border-b border-white/[0.07] px-4 py-3">
            <span className="font-display text-base font-bold tracking-[0.15em] text-white">NOTIFICATIONS</span>
            <span className="text-[11px] text-mist/50">
              {support === "ok" && typeof Notification !== "undefined" && Notification.permission === "granted"
                ? "🔔 Alerts on"
                : support === "denied"
                  ? "Alerts blocked in browser"
                  : ""}
            </span>
          </div>

          {shows === null ? (
            <p className="px-4 py-6 text-center text-sm text-mist/50">Loading…</p>
          ) : shows.length === 0 ? (
            <div className="px-5 py-6 text-center">
              <p className="text-sm text-mist/70">You aren&apos;t following any shows yet.</p>
              <p className="mt-2 text-xs leading-relaxed text-mist/50">
                Press <span className="text-white">🔔 Notify me of new episodes</span> on a show&apos;s page. Its new
                episodes will show up here.
              </p>
              <Link
                href="/#latest"
                onClick={close}
                className="mt-4 inline-block text-sm font-semibold text-jade hover:underline"
              >
                See the latest episodes →
              </Link>
            </div>
          ) : (
            <ul className="max-h-[min(420px,70vh)] overflow-y-auto py-1">
              {shows.map((s) => {
                const isNew = Boolean(s.latest && seen && s.latest.addedAt > seen);
                return (
                  <li key={s.id}>
                    <Link
                      href={s.latest ? `/anime/${s.id}/watch/${s.latest.episode}` : `/anime/${s.id}`}
                      onClick={close}
                      className={`flex items-center gap-3 px-4 py-2.5 transition hover:bg-white/[0.06] ${isNew ? "bg-jade/[0.06]" : ""}`}
                    >
                      {s.cover ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={s.cover} alt={`${s.title} poster`} className="h-14 w-10 shrink-0 rounded object-cover" />
                      ) : (
                        <span className="h-14 w-10 shrink-0 rounded bg-white/5" />
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-white">{s.title}</span>
                        <span className="block text-xs text-mist/60">
                          {s.latest ? (
                            <>
                              Episode {s.latest.episode} on Yunhai ·{" "}
                              <TimeAgo at={Math.floor(Date.parse(s.latest.addedAt) / 1000)} />
                            </>
                          ) : (
                            "No episodes on Yunhai yet"
                          )}
                        </span>
                        {s.nextAiring && (
                          <span className="block text-[11px] text-mist/40">
                            <Countdown at={s.nextAiring.airingAt} episode={s.nextAiring.episode} /> (airs in China)
                          </span>
                        )}
                      </span>
                      {isNew && (
                        <span className="shrink-0 rounded-md bg-cinnabar px-1.5 py-0.5 text-[10px] font-bold text-white">
                          NEW
                        </span>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
