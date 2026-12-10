"use client";

import type { Coming } from "@/lib/views";
import { LocalDate } from "./time";

/** After the newest episode on Yunhai: what has aired in China, and when it should be free here. */
export function ComingNote({
  coming,
  compact,
}: {
  coming: Coming;
  compact?: boolean;
}) {
  const { aired, upcoming, lagDays } = coming;
  const days = lagDays == null ? null : Math.max(1, Math.round(lagDays));
  return (
    <div className={compact ? "space-y-1 text-sm" : "glass mt-5 space-y-1 rounded-2xl p-4 text-sm"}>
      {aired ? (
        <>
          <p className="text-white/90">
            <span className="font-semibold text-gold">
              Episode {aired.episode}
            </span>{" "}
            aired in China on <LocalDate at={aired.airedAt} />.
          </p>
          <p className="text-mist/65">
            It comes to Yunhai as soon as the official channel posts it free
            {aired.expectedAt ? (
              <>
                {" "}
                (for this show that&apos;s usually about {days} day
                {days === 1 ? "" : "s"} later, so around{" "}
                <span className="text-white/85">
                  <LocalDate at={aired.expectedAt} />
                </span>
                )
              </>
            ) : null}
            . New uploads appear here within minutes.
          </p>
        </>
      ) : upcoming ? (
        <p className="text-white/90">
          You&apos;re up to date.{" "}
          <span className="font-semibold text-gold">
            Episode {upcoming.episode}
          </span>{" "}
          airs in China on <LocalDate at={upcoming.airsAt} />
          {days ? `, and is usually free here about ${days} day${days === 1 ? "" : "s"} after that` : ""}.
        </p>
      ) : null}
    </div>
  );
}
