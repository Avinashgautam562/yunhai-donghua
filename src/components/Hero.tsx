"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { Media } from "@/lib/anilist";
import { showHref, watchHref, type PagePaths } from "@/lib/links";
import { formatOf, plainText, score, statusOf, titleOf } from "@/lib/format";
import { Countdown } from "./time";

export function Hero({
  slides,
  paths,
}: {
  slides: (Media & { watchEpisode?: number | null })[];
  paths?: PagePaths;
}) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused || slides.length < 2) return;
    const id = setInterval(
      () => setIndex((i) => (i + 1) % slides.length),
      7000,
    );
    return () => clearInterval(id);
  }, [paused, slides.length]);

  if (!slides.length) return null;
  const m = slides[index];
  const synopsis = plainText(m.description)[0] ?? "";

  return (
    <section
      className="relative mx-auto mt-4 max-w-[1320px] px-3 sm:px-6"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      aria-roledescription="carousel"
    >
      <div className="relative h-[520px] overflow-hidden rounded-[28px] border border-white/10 sm:h-[480px]">
        {slides.map((s, i) => (
          <Image
            key={s.id}
            src={s.bannerImage!}
            alt={`${titleOf(s)} banner`}
            fill
            priority={i === 0}
            sizes="1320px"
            className={`object-cover transition-all duration-[1200ms] ${
              i === index ? "scale-100 opacity-100" : "scale-105 opacity-0"
            }`}
          />
        ))}
        {/* ink wash over the banner */}
        <div className="absolute inset-0 bg-gradient-to-r from-ink via-ink/70 to-ink/10" />
        <div className="absolute inset-0 bg-gradient-to-t from-ink via-transparent to-ink/30" />
        {/* drifting mist */}
        <div
          className="pointer-events-none absolute -bottom-6 left-0 h-32 w-[200%] mist-band opacity-40"
          style={{
            background:
              "radial-gradient(40% 60% at 25% 60%, rgb(200 215 235 / .25), transparent 70%), radial-gradient(40% 60% at 75% 60%, rgb(200 215 235 / .2), transparent 70%)",
          }}
        />

        {/* vertical native title, like a hanging scroll */}
        {m.title.native && (
          <div className="absolute right-6 top-6 hidden max-h-[85%] overflow-hidden md:block">
            <p
              key={m.id}
              className="rise vertical font-brush text-[56px] leading-[1.05] text-white/85 drop-shadow-[0_4px_24px_rgb(0_0_0_/_.8)]"
            >
              {m.title.native}
            </p>
          </div>
        )}

        <div className="absolute inset-x-0 bottom-0 p-4 sm:p-8">
          <div
            key={m.id}
            className="rise glass max-w-2xl rounded-2xl p-5 sm:p-6"
          >
            <div className="mb-3 flex flex-wrap items-center gap-2 text-[11px] font-semibold uppercase tracking-wider">
              <span className="cut-corner-sm bg-cinnabar px-2 py-1 text-white">
                Trending #{index + 1}
              </span>
              <span className="rounded-md border border-white/15 px-2 py-1 text-mist/80">
                {formatOf(m.format)} · {statusOf(m.status)}
              </span>
              {m.averageScore && (
                <span className="rounded-md bg-gold/15 px-2 py-1 text-gold">
                  ★ {score(m.averageScore)}
                </span>
              )}
            </div>
            <h1 className="font-display text-3xl font-bold leading-tight text-white sm:text-[44px]">
              {titleOf(m)}
            </h1>
            <p className="mt-1 text-sm text-mist/60">
              {m.studios.nodes[0]?.name ?? "—"}
              {m.seasonYear ? ` · ${m.seasonYear}` : ""} ·{" "}
              {m.genres.slice(0, 3).join(", ")}
            </p>
            <p className="mt-3 line-clamp-2 text-sm leading-relaxed text-mist/80">
              {synopsis}
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              {m.watchEpisode ? (
                <Link
                  href={watchHref(m.id, m.watchEpisode, paths)}
                  className="cut-corner-sm bg-jade px-5 py-2.5 text-sm font-bold text-ink transition hover:bg-white"
                >
                  ▶ Watch Ep {m.watchEpisode}
                </Link>
              ) : null}
              <Link
                href={showHref(m.id, paths)}
                className={
                  m.watchEpisode
                    ? "cut-corner-sm border border-white/20 bg-white/5 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-white/10"
                    : "cut-corner-sm bg-jade px-5 py-2.5 text-sm font-bold text-ink transition hover:bg-white"
                }
              >
                Details
              </Link>
              {m.nextAiringEpisode && (
                <span className="text-sm text-gold">
                  <Countdown
                    at={m.nextAiringEpisode.airingAt}
                    episode={m.nextAiringEpisode.episode}
                  />
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* dots on phones */}
      <div className="mt-3 flex justify-center gap-1.5 sm:hidden">
        {slides.map((s, i) => (
          <button
            key={s.id}
            onClick={() => setIndex(i)}
            aria-label={`Show ${titleOf(s)}`}
            className={`h-1.5 rounded-full transition-all ${i === index ? "w-6 bg-gold" : "w-1.5 bg-white/25"}`}
          />
        ))}
      </div>

      {/* thumbnail rail */}
      <div className="scrollbar-none -mt-10 hidden justify-end sm:flex gap-2 overflow-x-auto px-4 pb-1 sm:px-8">
        {slides.map((s, i) => (
          <button
            key={s.id}
            onClick={() => setIndex(i)}
            aria-label={`Show ${titleOf(s)}`}
            className={`cut-corner-sm relative h-[72px] w-[52px] shrink-0 overflow-hidden border-2 transition ${
              i === index
                ? "-translate-y-2 border-gold"
                : "border-transparent opacity-60 hover:opacity-100"
            }`}
          >
            {s.coverImage.large && (
              <Image
                src={s.coverImage.large}
                alt={`${titleOf(s)} poster`}
                fill
                sizes="52px"
                className="object-cover"
              />
            )}
          </button>
        ))}
      </div>
    </section>
  );
}
