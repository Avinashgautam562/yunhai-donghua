import Link from "next/link";
import type { ModelSeason, ModelShow } from "@/lib/model/read";
import { SectionTitle } from "@/components/ui";

const KIND_LABEL: Record<ModelSeason["kind"], string> = {
  season: "Season",
  arc: "Arc",
  film: "Film",
  special: "Special",
  recap: "Recap",
};

function label(s: ModelSeason): string {
  if (s.kind === "season" && s.number) return s.key.includes("-") ? `Season ${s.number}, part ${s.key.split("-")[1]}` : `Season ${s.number}`;
  return s.title ?? `${KIND_LABEL[s.kind]} ${s.key.split("-")[1]}`;
}

/** The show's seasons, then its arcs, specials and films, for /donghua pages. */
export function SeasonNav({ show, current }: { show: ModelShow; current: ModelSeason }) {
  const seasons = show.seasons.filter((s) => s.kind === "season");
  const others = show.seasons.filter((s) => s.kind !== "season");
  const chip = (s: ModelSeason) => (
    <li key={s.id}>
      <Link
        href={`/donghua/${show.slug}/${s.key}`}
        aria-current={s.id === current.id ? "page" : undefined}
        className={`block rounded-lg px-3 py-1.5 text-sm font-semibold transition ${
          s.id === current.id
            ? "bg-jade text-ink"
            : s.episodes
              ? "border border-white/15 text-white/85 hover:border-jade/60 hover:text-white"
              : "border border-white/[0.07] text-mist/45 hover:text-mist/80"
        }`}
      >
        {label(s)}
        {s.episodes > 0 && <span className="ml-1.5 text-xs font-normal opacity-70">{s.episodes}</span>}
      </Link>
    </li>
  );
  if (show.seasons.length < 2) return null;
  return (
    <section className="mt-12">
      <SectionTitle
        glyph="季"
        title={`${show.titleEn ?? show.titlePinyin ?? show.titleZh} · ${show.titleZh}`}
        sub={`${seasons.length} ${seasons.length === 1 ? "season" : "seasons"}${others.length ? `, ${others.length} arcs, specials and films` : ""} · the number is how many episodes play on Yunhai`}
      />
      <ul className="flex flex-wrap gap-2">{seasons.map(chip)}</ul>
      {others.length > 0 && (
        <details className="mt-3" open={others.some((s) => s.id === current.id) || others.length <= 6}>
          <summary className="cursor-pointer text-sm text-mist/60 hover:text-white">Arcs, specials and films</summary>
          <ul className="mt-2 flex flex-wrap gap-2">{others.map(chip)}</ul>
        </details>
      )}
    </section>
  );
}
