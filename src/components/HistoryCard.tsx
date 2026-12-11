"use client";

import Image from "next/image";
import Link from "next/link";
import { useHydrated } from "@/lib/guest-store";
import { finishedOf, progressOf } from "@/lib/watch-prefs";

export type HistoryRow = {
  media_id: number;
  title: string;
  cover: string | null;
  last_episode: number | null;
  updated_at: string;
};

type State =
  | { kind: "viewed" }
  | { kind: "partway"; left: number; pct: number }
  | { kind: "next"; next: number }
  | { kind: "caughtUp" };

/** What this browser knows about the last episode: how far in, finished (and what's next), or just opened. */
function stateOf(row: HistoryRow): State {
  const ep = row.last_episode;
  if (!ep) return { kind: "viewed" };
  const done = finishedOf(row.media_id);
  // finished after the history entry was written: the next episode is what to watch
  if (done && done.episode >= ep)
    return done.next
      ? { kind: "next", next: done.next }
      : { kind: "caughtUp" };
  const p = progressOf(row.media_id, ep);
  if (p && p.d > 0)
    return {
      kind: "partway",
      left: Math.max(1, Math.round((p.d - p.t) / 60)),
      pct: Math.min(100, Math.round((p.t / p.d) * 100)),
    };
  return { kind: "viewed" };
}

export function HistoryCard({ row }: { row: HistoryRow }) {
  const hydrated = useHydrated();
  const st: State = hydrated ? stateOf(row) : { kind: "viewed" };
  const base = `/anime/${row.media_id}`;
  const href =
    st.kind === "next"
      ? `${base}/watch/${st.next}`
      : st.kind === "caughtUp" || !row.last_episode
        ? base
        : `${base}/watch/${row.last_episode}`;
  const label =
    st.kind === "next"
      ? `▶ Up next · Episode ${st.next}`
      : st.kind === "caughtUp"
        ? `✓ Caught up on Episode ${row.last_episode}`
        : st.kind === "partway"
          ? `▶ Episode ${row.last_episode} · ${st.left} min left`
          : row.last_episode
            ? `▶ Episode ${row.last_episode}`
            : "Viewed";
  return (
    <Link
      href={href}
      className="group glass flex w-[260px] shrink-0 snap-start items-center gap-3 rounded-2xl p-2 pr-3 transition hover:border-jade/40"
    >
      <div className="cut-corner-sm relative h-[72px] w-[52px] shrink-0 overflow-hidden">
        {row.cover && (
          <Image
            src={row.cover}
            alt={`${row.title} poster`}
            fill
            sizes="52px"
            className="object-cover"
          />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="line-clamp-2 text-[13px] font-semibold text-white/90 group-hover:text-jade">
          {row.title}
        </p>
        <p
          className={`mt-1 text-[11px] font-semibold ${st.kind === "caughtUp" ? "text-mist/60" : "text-gold"}`}
        >
          {label}
        </p>
        {st.kind === "partway" && (
          <div
            className="mt-1.5 h-1 overflow-hidden rounded-full bg-white/10"
            role="progressbar"
            aria-valuenow={st.pct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={`${st.pct}% watched`}
          >
            <div className="h-full rounded-full bg-jade" style={{ width: `${st.pct}%` }} />
          </div>
        )}
      </div>
    </Link>
  );
}
