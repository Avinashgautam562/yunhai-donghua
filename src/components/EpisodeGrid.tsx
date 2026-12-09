import Link from "next/link";
import type { EpisodePlan } from "@/lib/views";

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

/** Every known episode of a show, marked available / aired but not here / upcoming. */
export function EpisodeGrid({
  mediaId,
  plan,
}: {
  mediaId: number;
  plan: EpisodePlan;
}) {
  return (
    <div className="glass rounded-2xl p-4">
      <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-mist/60">
        <Legend cls={STYLE.available} label={`On Yunhai (${plan.available})`} />
        <Legend
          cls={STYLE.aired}
          label={`Aired · not on Yunhai yet (${plan.aired - plan.available})`}
        />
        {(plan.upcoming ?? 0) > 0 && (
          <Legend cls={STYLE.upcoming} label={`Upcoming (${plan.upcoming})`} />
        )}
      </div>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(52px,1fr))] gap-1.5">
        {plan.list.map((e) => {
          const cls = `flex h-9 items-center justify-center rounded-lg border text-xs font-bold tabular-nums ${STYLE[e.status]}`;
          return (
            <li key={e.episode}>
              {e.status === "available" ? (
                <Link
                  href={`/anime/${mediaId}/watch/${e.episode}`}
                  title={`Episode ${e.episode} · ${TITLE.available}`}
                  className={`${cls} transition`}
                >
                  ▶ {e.episode}
                </Link>
              ) : (
                <span
                  title={`Episode ${e.episode} · ${TITLE[e.status]}`}
                  aria-label={`Episode ${e.episode}, ${TITLE[e.status]}`}
                  className={cls}
                >
                  {e.episode}
                </span>
              )}
            </li>
          );
        })}
      </ul>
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
