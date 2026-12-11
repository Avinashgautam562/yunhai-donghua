"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import type { Media } from "@/lib/anilist";
import { showHref, type PagePaths } from "@/lib/links";
import { score, titleOf } from "@/lib/format";

const RANK_COLORS = [
  "bg-gold text-ink",
  "bg-mist text-ink",
  "bg-[#c98a5a] text-ink",
];

/** AniList's rankings, with the shows that play on Yunhai moved to the top (the server orders them). */
export function Rankings({
  tabs,
  onYunhai,
  paths,
}: {
  tabs: { label: string; items: Media[] }[];
  onYunhai: number[];
  paths?: PagePaths;
}) {
  const [active, setActive] = useState(0);
  const items = tabs[active].items;
  return (
    <div className="glass rounded-2xl p-4">
      <div className="mb-3 grid grid-cols-3 gap-1 rounded-xl bg-black/30 p-1">
        {tabs.map((t, i) => (
          <button
            key={t.label}
            onClick={() => setActive(i)}
            className={`rounded-lg py-1.5 text-xs font-semibold transition ${
              i === active
                ? "bg-white/10 text-white"
                : "text-mist/50 hover:text-white"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <ol className="space-y-1.5">
        {items.map((m, i) => (
          <li key={m.id}>
            <Link
              href={showHref(m.id, paths)}
              className="group flex items-center gap-3 rounded-xl p-1.5 transition hover:bg-white/[0.05]"
            >
              <span
                className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg font-display text-base font-bold ${
                  RANK_COLORS[i] ?? "border border-white/15 text-mist/60"
                }`}
              >
                {i + 1}
              </span>
              <div className="cut-corner-sm relative h-[54px] w-[40px] shrink-0 overflow-hidden">
                {m.coverImage.large && (
                  <Image
                    src={m.coverImage.large}
                    alt={`${titleOf(m)} poster`}
                    fill
                    sizes="40px"
                    className="object-cover"
                  />
                )}
              </div>
              <div className="min-w-0">
                <p className="line-clamp-2 text-[13px] font-semibold leading-snug text-white/90 group-hover:text-jade">
                  {titleOf(m)}
                </p>
                <p className="mt-0.5 text-[11px] text-mist/50">
                  {onYunhai.includes(m.id) && (
                    <span className="font-semibold text-jade">▶ On Yunhai · </span>
                  )}
                  <span className="text-gold">★ {score(m.averageScore)}</span> ·{" "}
                  {m.genres.slice(0, 2).join(", ")}
                </p>
              </div>
            </Link>
          </li>
        ))}
      </ol>
    </div>
  );
}
