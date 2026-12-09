"use client";

import Image from "next/image";
import { useState } from "react";

/**
 * Shows the first picture that loads from `sources` (chosen character → account photo → default character),
 * and `fallback` (e.g. an initial) if none do, so an avatar is never an empty box.
 */
export function Avatar({
  sources,
  fallback,
  size,
}: {
  sources: (string | null | undefined)[];
  fallback: React.ReactNode;
  size: number;
}) {
  const list = sources.filter((s): s is string => Boolean(s));
  const key = list.join("|");
  return <AvatarInner key={key} list={list} fallback={fallback} size={size} />;
}

function AvatarInner({
  list,
  fallback,
  size,
}: {
  list: string[];
  fallback: React.ReactNode;
  size: number;
}) {
  const [i, setI] = useState(0);
  const src = list[i];
  if (!src) return <>{fallback}</>;
  return (
    <Image
      src={src}
      alt=""
      fill
      sizes={`${size}px`}
      // AniList pictures go through Next's optimiser; account photos (Google etc.) are loaded as-is
      unoptimized={!src.startsWith("https://s4.anilist.co/")}
      referrerPolicy="no-referrer"
      onError={() => setI((n) => n + 1)}
      className="object-cover object-top"
    />
  );
}
