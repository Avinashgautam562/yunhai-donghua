"use client";

import { useEffect, useState } from "react";

/** Current time, ticking. null during server render so the prerendered HTML stays stable. */
export function useNow(intervalMs = 30_000) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const id = setInterval(tick, intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

export function relative(seconds: number) {
  const abs = Math.abs(seconds);
  const d = Math.floor(abs / 86400);
  const h = Math.floor((abs % 86400) / 3600);
  const m = Math.floor((abs % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${Math.max(m, 1)}m`;
}

export function TimeAgo({ at }: { at: number }) {
  const now = useNow(60_000);
  if (now === null) return <span>&nbsp;</span>;
  const diff = Math.floor(now / 1000) - at;
  return <span>{diff < 60 ? "just now" : `${relative(diff)} ago`}</span>;
}

export function Countdown({ at, episode }: { at: number; episode: number }) {
  const now = useNow(1000);
  if (now === null) return <span className="opacity-0">Ep {episode}</span>;
  const diff = at - Math.floor(now / 1000);
  if (diff <= 0) return <span>Ep {episode} is out</span>;
  return (
    <span>
      Ep {episode} in <span className="tabular-nums">{relative(diff)}</span>
    </span>
  );
}

export function LocalTime({ at, withDay }: { at: number; withDay?: boolean }) {
  const now = useNow(600_000);
  if (now === null) return <span>&nbsp;</span>;
  return (
    <span>
      {new Date(at * 1000).toLocaleString(undefined, {
        weekday: withDay ? "short" : undefined,
        month: withDay ? "short" : undefined,
        day: withDay ? "numeric" : undefined,
        hour: "2-digit",
        minute: "2-digit",
      })}
    </span>
  );
}

/** A date in the viewer's own time zone ("Sat 13 Dec"). at: milliseconds. */
export function LocalDate({ at }: { at: number }) {
  const now = useNow(600_000);
  if (now === null) return <span>&nbsp;</span>;
  return (
    <span>
      {new Date(at).toLocaleDateString(undefined, {
        weekday: "short",
        day: "numeric",
        month: "short",
      })}
    </span>
  );
}
