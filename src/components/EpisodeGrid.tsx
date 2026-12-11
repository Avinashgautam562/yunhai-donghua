"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import type { Availability } from "@/lib/views";

/** Episodes shown at once. Long shows (Renegade Immortal has 160+) are split into ranges of this size. */
const RANGE = 50;

const STYLE = {
  available: "border-jade/40 bg-jade/15 text-jade hover:bg-jade hover:text-ink",
  aired: "border-white/10 bg-white/[0.03] text-mist/45",
  upcoming: "border-dashed border-gold/35 text-gold/70",
} as const;

const TITLE = {
  available: "Watch on Yunhai",
  aired: "Aired · not on Yunhai yet",
  upcoming: "Upcoming",
} as const;

const AIR_DATE = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "Asia/Shanghai",
});

/** Compact rows, so a long show sends numbers, not hundreds of rendered cards. */
export type GridEpisode = { episode: number; status: Availability; airingAt: number | null };
export type GridVideo = { episode: number; thumbnail: string | null; servers: number };

/** Tooltip text: status, plus the China air date when AniList or the schedule knows it. */
const tip = (e: GridEpisode) =>
  `Episode ${e.episode} · ${TITLE[e.status]}${
    e.airingAt
      ? ` · ${e.status === "upcoming" ? "airs" : "aired"} ${AIR_DATE.format(e.airingAt * 1000)} (China)`
      : ""
  }`;

const rangeOf = (episode: number) => Math.floor((Math.max(1, episode) - 1) / RANGE);

/**
 * A show's episodes: thumbnail cards for the ones on Yunhai, then every episode from 1 to the latest as a tile
 * (available / aired but not here / upcoming; none is skipped). Long shows get ranges of 50, newest first.
 */
export function EpisodeGrid({
  mediaId,
  watchBase,
  title,
  fallbackImage,
  list,
  videos,
  counts,
}: {
  mediaId: number;
  /** Where episode links point; default "/anime/<mediaId>/watch". */
  watchBase?: string;
  title: string;
  fallbackImage: string | null;
  /** Newest first. */
  list: GridEpisode[];
  /** Newest first. */
  videos: GridVideo[];
  counts: { available: number; airedOnly: number; upcoming: number };
}) {
  const highest = Math.max(0, ...list.map((e) => e.episode), ...videos.map((v) => v.episode));
  const ranges = highest ? rangeOf(highest) + 1 : 1;
  // open on the newest range that has aired episodes (not one holding only upcoming ones)
  const newestAired = list.find((e) => e.status !== "upcoming")?.episode ?? videos[0]?.episode ?? 1;
  const [range, setRange] = useState(rangeOf(newestAired));
  const inRange = (ep: number) => rangeOf(ep) === range;
  const shownVideos = ranges > 1 ? videos.filter((v) => inRange(v.episode)) : videos;
  const shownList = ranges > 1 ? list.filter((e) => inRange(e.episode)) : list;

  return (
    <div className="space-y-4">
      {ranges > 1 && (
        <div role="tablist" aria-label="Episode ranges" className="flex flex-wrap gap-1.5">
          {Array.from({ length: ranges }, (_, i) => ranges - 1 - i).map((r) => {
            const from = r * RANGE + 1;
            const to = Math.min((r + 1) * RANGE, highest);
            const on = r === range;
            return (
              <button
                key={r}
                role="tab"
                aria-selected={on}
                onClick={() => setRange(r)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold tabular-nums transition ${
                  on
                    ? "border-jade/60 bg-jade/10 text-jade"
                    : "border-white/10 text-mist/70 hover:text-jade"
                }`}
              >
                {from}–{to}
              </button>
            );
          })}
        </div>
      )}

      {shownVideos.length > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {shownVideos.map((v) => {
            const img = v.thumbnail ?? fallbackImage;
            return (
              <Link
                key={v.episode}
                href={`${watchBase ?? `/anime/${mediaId}/watch`}/${v.episode}`}
                className="group glass overflow-hidden rounded-xl"
              >
                <div className="relative aspect-video">
                  {img && (
                    <Image
                      src={img}
                      alt={`${title} episode ${v.episode}`}
                      fill
                      sizes="(min-width:768px) 260px, 45vw"
                      // thumbnails come from several video hosts, so they're shown as-is
                      unoptimized={Boolean(v.thumbnail)}
                      className="object-cover transition duration-500 group-hover:scale-105"
                    />
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/70 to-transparent" />
                  <span className="cut-corner-sm absolute bottom-2 left-2 bg-cinnabar px-2 py-0.5 text-[11px] font-bold text-white">
                    Ep {v.episode}
                  </span>
                  <span className="absolute inset-0 grid place-items-center opacity-0 transition group-hover:opacity-100">
                    <span className="grid h-11 w-11 place-items-center rounded-full bg-jade/90 text-ink">
                      ▶
                    </span>
                  </span>
                </div>
                {v.servers > 1 && (
                  <p className="truncate px-2.5 py-2 text-[11px] text-mist/55">
                    {v.servers} servers
                  </p>
                )}
              </Link>
            );
          })}
        </div>
      )}

      {shownList.length > 0 && (
        <div className="glass rounded-2xl p-4">
          <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-mist/60">
            <Legend cls={STYLE.available} label={`On Yunhai (${counts.available})`} />
            <Legend cls={STYLE.aired} label={`Aired · not on Yunhai yet (${counts.airedOnly})`} />
            {counts.upcoming > 0 && (
              <Legend cls={STYLE.upcoming} label={`Upcoming (${counts.upcoming})`} />
            )}
          </div>
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(52px,1fr))] gap-1.5">
            {shownList.map((e) => {
              const cls = `flex h-9 items-center justify-center rounded-lg border text-xs font-bold tabular-nums ${STYLE[e.status]}`;
              return (
                <li key={e.episode}>
                  {e.status === "available" ? (
                    <Link
                      href={`${watchBase ?? `/anime/${mediaId}/watch`}/${e.episode}`}
                      title={tip(e)}
                      className={`${cls} transition`}
                    >
                      ▶ {e.episode}
                    </Link>
                  ) : (
                    <span title={tip(e)} aria-label={tip(e)} aria-disabled="true" className={cls}>
                      {e.episode}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}

function Legend({ cls, label }: { cls: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={`inline-block h-3 w-3 rounded border ${cls}`} />
      {label}
    </span>
  );
}
