"use client";

import Image from "next/image";
import Link from "next/link";
import { useMemo, useState } from "react";
import type { Media } from "@/lib/anilist";
import { showHref, watchHref, type PagePaths } from "@/lib/links";

type AiringItem = {
  episode: number;
  airingAt: number;
  media: Media;
  playable?: boolean;
};
import { titleOf } from "@/lib/format";
import { LocalTime, useNow } from "./time";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const GLYPHS = ["一", "二", "三", "四", "五", "六", "日"];

function startOfWeek(now: number) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  const dow = (d.getDay() + 6) % 7; // Monday = 0
  d.setDate(d.getDate() - dow);
  return d.getTime();
}

export function WeeklySchedule({ items, paths }: { items: AiringItem[]; paths?: PagePaths }) {
  const now = useNow(60_000);
  const [picked, setPicked] = useState<number | null>(null);

  const { days, today } = useMemo(() => {
    const buckets: AiringItem[][] = DAYS.map(() => []);
    if (now === null) return { days: buckets, today: -1 };
    const start = startOfWeek(now);
    for (const it of items) {
      const idx = Math.floor((it.airingAt * 1000 - start) / 86_400_000);
      if (idx >= 0 && idx < 7) buckets[idx].push(it);
    }
    buckets.forEach((b) => b.sort((a, z) => a.airingAt - z.airingAt));
    return { days: buckets, today: Math.floor((now - start) / 86_400_000) };
  }, [items, now]);

  const active = picked ?? today;
  const list = active >= 0 ? days[active] : [];

  return (
    <div className="glass rounded-2xl p-4 sm:p-5">
      <div className="scrollbar-none grid grid-cols-7 gap-1.5 overflow-x-auto sm:gap-2">
        {DAYS.map((d, i) => (
          <button
            key={d}
            onClick={() => setPicked(i)}
            className={`relative min-w-[64px] rounded-xl px-2 py-2.5 text-center transition ${
              i === active
                ? "bg-cinnabar text-white shadow-[0_10px_30px_-10px_rgb(226_72_61_/_.8)]"
                : "bg-white/[0.03] text-mist/70 hover:bg-white/[0.07]"
            }`}
          >
            <span className="block font-brush text-xl leading-none">
              {GLYPHS[i]}
            </span>
            <span className="mt-1 block text-[11px] font-semibold uppercase tracking-wider">
              {i === today ? "Today" : d}
            </span>
            <span className="block text-[10px] opacity-70">
              {now === null ? "·" : `${days[i].length} ep`}
            </span>
          </button>
        ))}
      </div>

      <div className="mt-4 min-h-[140px]">
        {now === null ? (
          <div className="grid gap-2 sm:grid-cols-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <div
                key={i}
                className="h-[76px] animate-pulse rounded-xl bg-white/[0.04]"
              />
            ))}
          </div>
        ) : list.length === 0 ? (
          <p className="py-10 text-center text-sm text-mist/50">
            No episodes scheduled for this day.
          </p>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2">
            {list.map((it) => {
              const aired = it.airingAt * 1000 <= now;
              return (
                <li key={`${it.media.id}-${it.episode}`}>
                  <Link
                    href={
                      it.playable
                        ? watchHref(it.media.id, it.episode, paths)
                        : showHref(it.media.id, paths)
                    }
                    className="group flex items-center gap-3 rounded-xl border border-white/[0.06] bg-black/20 p-2 pr-3 transition hover:border-jade/40 hover:bg-white/[0.05]"
                  >
                    <div className="cut-corner-sm relative h-[60px] w-[44px] shrink-0 overflow-hidden">
                      {it.media.coverImage.large && (
                        <Image
                          src={it.media.coverImage.large}
                          alt={`${titleOf(it.media)} poster`}
                          fill
                          sizes="44px"
                          className="object-cover"
                        />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-white/90 group-hover:text-jade">
                        {titleOf(it.media)}
                      </p>
                      <p className="text-xs text-mist/50">
                        Episode {it.episode}
                        {it.playable && (
                          <span className="ml-2 font-semibold text-jade">
                            ▶ Watch
                          </span>
                        )}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-bold tabular-nums text-white/90">
                        <LocalTime at={it.airingAt} />
                      </p>
                      <p
                        className={`text-[10px] font-semibold uppercase tracking-wider ${!aired ? "text-gold" : it.playable ? "text-jade" : "text-mist/45"}`}
                      >
                        {!aired
                          ? "Upcoming"
                          : it.playable
                            ? "On Yunhai"
                            : "Not on Yunhai yet"}
                      </p>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <p className="mt-3 text-[11px] text-mist/40">
        Times shown in your local time zone.
      </p>
    </div>
  );
}
