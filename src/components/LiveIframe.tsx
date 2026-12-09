"use client";

import { useLayoutEffect, useRef } from "react";

type Props = {
  src: string;
  title: string;
  className?: string;
  allow?: string;
  allowFullScreen?: boolean;
  referrerPolicy?: ReferrerPolicy;
  loading?: "lazy" | "eager";
  onLoad?: () => void;
};

/**
 * An iframe that only exists while its page is on screen. Next.js keeps pages you navigated away from
 * mounted but hidden (React Activity) so "back" is instant; a plain iframe there keeps playing sound.
 * Effects are torn down when the page is hidden, so the iframe is created here and removed in the
 * cleanup. (Removing it, rather than changing its src, adds no entry to the browser's back history.)
 */
export function LiveIframe({
  src,
  title,
  className,
  allow,
  allowFullScreen,
  referrerPolicy,
  loading,
  onLoad,
}: Props) {
  const box = useRef<HTMLDivElement>(null);
  const loaded = useRef(onLoad);
  useLayoutEffect(() => {
    loaded.current = onLoad;
  });
  useLayoutEffect(() => {
    const parent = box.current;
    if (!parent) return;
    const f = document.createElement("iframe");
    f.title = title;
    if (allow) f.allow = allow;
    if (allowFullScreen) f.allowFullscreen = true;
    if (referrerPolicy) f.referrerPolicy = referrerPolicy;
    if (loading) f.loading = loading;
    f.className = "block h-full w-full";
    f.addEventListener("load", () => loaded.current?.());
    f.src = src;
    parent.appendChild(f);
    return () => f.remove();
  }, [src, title, allow, allowFullScreen, referrerPolicy, loading]);
  return <div ref={box} className={className} />;
}
