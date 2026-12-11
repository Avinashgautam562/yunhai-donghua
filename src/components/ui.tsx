import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import type { Media } from "@/lib/anilist";
import { formatOf, score, titleOf } from "@/lib/format";

export function SectionTitle({
  glyph,
  title,
  sub,
  action,
  id,
}: {
  glyph: string;
  title: string;
  sub?: ReactNode;
  action?: ReactNode;
  id?: string;
}) {
  return (
    <div id={id} className="mb-5 flex scroll-mt-28 items-end gap-4">
      <span className="seal h-11 w-11 shrink-0 text-2xl">{glyph}</span>
      <div className="min-w-0">
        <h2 className="font-display text-[28px] font-bold leading-none tracking-wide text-white">
          {title}
        </h2>
        {sub && (
          <p className="mt-1.5 text-xs uppercase tracking-[0.22em] text-mist/50">
            {sub}
          </p>
        )}
      </div>
      <BrushLine className="mb-1.5 hidden h-3 flex-1 sm:block" />
      {action}
    </div>
  );
}

export function BrushLine({ className = "" }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 400 12"
      preserveAspectRatio="none"
      aria-hidden
    >
      <path
        d="M2 7 C60 3 120 9 190 6 S320 3 398 6"
        stroke="url(#bl)"
        strokeWidth="2.5"
        strokeLinecap="round"
        fill="none"
      />
      <defs>
        <linearGradient id="bl" x1="0" x2="1">
          <stop offset="0" stopColor="#e9c27b" stopOpacity=".7" />
          <stop offset="1" stopColor="#e9c27b" stopOpacity="0" />
        </linearGradient>
      </defs>
    </svg>
  );
}

export function PosterCard({
  media,
  badge,
  caption,
  priority,
  href,
  badgeMuted,
}: {
  media: Media;
  href?: string;
  badge?: string;
  /** Grey badge, e.g. for an episode that aired but can't be played here. */
  badgeMuted?: boolean;
  caption?: ReactNode;
  priority?: boolean;
}) {
  const img = media.coverImage.extraLarge || media.coverImage.large;
  const tint = media.coverImage.color ?? "#5fd4b4";
  return (
    <Link
      href={href ?? `/anime/${media.id}`}
      className="group block"
      style={{ ["--tint" as string]: tint }}
    >
      <div className="cut-corner relative aspect-[2/3] overflow-hidden bg-ink-2 transition duration-300 group-hover:-translate-y-1">
        {img && (
          <Image
            src={img}
            alt={`${titleOf(media)} poster`}
            fill
            priority={priority}
            sizes="(min-width:1280px) 200px, (min-width:768px) 22vw, 45vw"
            className="object-cover transition duration-500 group-hover:scale-[1.06]"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/10 to-transparent" />
        <div className="absolute inset-0 opacity-0 ring-2 ring-inset ring-[var(--tint)] transition group-hover:opacity-70" />
        <div className="absolute left-2 top-2 flex gap-1.5">
          {media.format && (
            <span className="rounded-md border border-white/15 bg-black/45 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-white/85 backdrop-blur-md">
              {formatOf(media.format)}
            </span>
          )}
        </div>
        {media.averageScore && (
          <span className="absolute right-2 top-2 rounded-md bg-gold/90 px-1.5 py-0.5 text-[10px] font-bold text-black">
            ★ {score(media.averageScore)}
          </span>
        )}
        {badge && (
          <span
            className={`cut-corner-sm absolute bottom-2 left-2 px-2 py-1 text-[11px] font-bold shadow-lg ${badgeMuted ? "bg-black/70 text-mist/80 backdrop-blur" : "bg-cinnabar text-white"}`}
          >
            {badge}
          </span>
        )}
      </div>
      <h3 className="mt-2.5 line-clamp-2 text-[13.5px] font-semibold leading-snug text-white/90 transition group-hover:text-jade">
        {titleOf(media)}
      </h3>
      {caption && (
        <div className="mt-0.5 text-[11.5px] text-mist/50">{caption}</div>
      )}
    </Link>
  );
}

export function GenreList({
  genres,
  max = 3,
}: {
  genres: string[];
  max?: number;
}) {
  return (
    <span className="text-mist/55">{genres.slice(0, max).join(" · ")}</span>
  );
}
