import Link from "next/link";
import { Suspense } from "react";
import { requireAdmin } from "@/lib/auth";
import { waitingPages } from "@/lib/model/link";
import { checkConsistency, type ConsistencyReport } from "@/lib/model/consistency";
import { FixModelLinksButton } from "../forms";
import { buildProposal, type ProposedShow } from "@/lib/model/propose";
import { Cover, Panel, Pill, Stat } from "../ui";

export const metadata = { title: "Shows & seasons · Admin", robots: { index: false } };
/** The first build walks AniList slowly on purpose (about a minute, longer when AniList is busy); cached for an hour after. */
export const maxDuration = 300;

/**
 * Data model step 2: review the proposed shows and seasons (read-only), and step 7: the episode links check.
 * See docs/data-model-plan.md.
 */
export default function ModelPage({ searchParams }: { searchParams: Promise<{ view?: string; q?: string }> }) {
  return (
    <main className="mx-auto mt-8 max-w-[1100px] px-3 sm:px-6">
      <Suspense fallback={<p className="text-mist/50">Building the proposal…</p>}>
        <Model searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

const VIEWS = {
  flagged: "Needs a look",
  multi: "More than one season",
  all: "All",
} as const;
type View = keyof typeof VIEWS;

async function Model({ searchParams }: { searchParams: Promise<{ view?: string; q?: string }> }) {
  await requireAdmin();
  const sp = await searchParams;
  const view: View = sp.view && Object.hasOwn(VIEWS, sp.view) ? (sp.view as View) : "flagged";
  const q = (sp.q ?? "").trim().toLowerCase().slice(0, 100);
  const [p, waiting, check] = await Promise.all([
    buildProposal(),
    waitingPages().catch(() => null),
    checkConsistency().catch(() => null),
  ]);

  const shown = p.shows.filter((s) => {
    if (q && !matches(s, q)) return false;
    if (view === "flagged") return s.flags.some((f) => !INFO_ONLY.test(f));
    if (view === "multi") return s.seasons.length > 1;
    return true;
  });

  return (
    <div className="space-y-6">
      <Panel
        title="Shows & seasons"
        desc={
          <>
            Proposed grouping from AniList&apos;s sequel links, for review. <strong>Nothing is saved from this page.</strong>{" "}
            Built {new Date(p.builtAt).toLocaleString("en-GB", { timeZone: "UTC" })} UTC.
          </>
        }
      >
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Shows" value={p.stats.shows} note={`${p.stats.localPages} are Yunhai's own pages`} />
          <Stat label="Seasons, arcs, films" value={p.stats.seasons} note={`from ${p.stats.entriesRead} AniList entries`} />
          <Stat label="AniList ids with videos" value={p.stats.anilistIdsWithVideos} />
          <Stat label="Flagged" value={p.stats.flagged} note="includes 'no English title'" />
        </div>
      </Panel>

      <Panel
        title="Not in the model yet"
        desc="Pages whose videos have no episode in the saved shows yet. They play as before; they join a show in a later step."
      >
        {waiting == null ? (
          <p className="text-sm text-gold">Couldn&apos;t read the video rows just now.</p>
        ) : waiting.length === 0 ? (
          <p className="text-sm text-jade">None: every video is linked to an episode.</p>
        ) : (
          <ul className="flex flex-wrap gap-2 text-sm">
            {waiting.map((w) => (
              <li key={w.mediaId}>
                <Link href={`/anime/${w.mediaId}`} className="rounded-lg border border-white/10 px-2.5 py-1 text-mist/80 hover:text-white">
                  #{w.mediaId} · {w.rows} {w.rows === 1 ? "video" : "videos"}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <ConsistencyPanel report={check} />

      <div className="flex flex-wrap items-center gap-2">
        {(Object.keys(VIEWS) as View[]).map((v) => (
          <Link
            key={v}
            href={{ query: { view: v, ...(q ? { q } : {}) } }}
            aria-current={v === view ? "page" : undefined}
            className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${
              v === view ? "bg-jade text-ink" : "border border-white/10 text-mist/70 hover:text-white"
            }`}
          >
            {VIEWS[v]}
          </Link>
        ))}
        <form className="ml-auto" action="/admin/model">
          <input type="hidden" name="view" value={view} />
          <input
            name="q"
            defaultValue={q}
            placeholder="Find a show (any name or slug)"
            aria-label="Find a show"
            className="w-64 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 text-sm text-white placeholder:text-mist/40"
          />
        </form>
      </div>
      <p className="text-sm text-mist/55">
        {shown.length} {shown.length === 1 ? "show" : "shows"}
      </p>

      <ul className="space-y-3">
        {shown.slice(0, 200).map((s) => (
          <ShowCard key={s.key} show={s} />
        ))}
      </ul>
      {shown.length > 200 && <p className="text-sm text-mist/55">First 200 shown: search to narrow down.</p>}
    </div>
  );
}

/** Flags that are only information, not a reason to look. */
const INFO_ONLY = /^(No English title|Yunhai's own page)/;

const matches = (s: ProposedShow, q: string) =>
  s.slug.includes(q) ||
  s.aliases.some((a) => a.alias.toLowerCase().includes(q)) ||
  s.seasons.some((x) => String(x.anilistId) === q);

const KIND_TONE = { season: "jade", arc: "mist", film: "gold", special: "gold", recap: "mist" } as const;

function ShowCard({ show: s }: { show: ProposedShow }) {
  return (
    <li className="glass rounded-2xl p-4">
      <div className="flex gap-4">
        <Cover src={s.posterUrl} w={56} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h3 className="font-display text-lg font-bold text-white">{s.titleEn ?? s.titlePinyin ?? s.titleZh}</h3>
            <span className="text-mist/70">{s.titleZh}</span>
            <code className="text-xs text-mist/50">/donghua/{s.slug}</code>
            <Pill tone={s.status === "airing" ? "jade" : "mist"}>{s.status}</Pill>
          </div>
          {s.flags.length > 0 && (
            <ul className="mt-2 flex flex-wrap gap-1.5">
              {s.flags.map((f) => (
                <li key={f}>
                  <Pill tone={INFO_ONLY.test(f) ? "mist" : "gold"}>{f}</Pill>
                </li>
              ))}
            </ul>
          )}
          <table className="mt-3 w-full text-left text-sm">
            <thead className="text-xs text-mist/45">
              <tr>
                <th className="py-1 pr-3 font-normal">#</th>
                <th className="py-1 pr-3 font-normal">Kind</th>
                <th className="py-1 pr-3 font-normal">Title</th>
                <th className="py-1 pr-3 font-normal">Starts</th>
                <th className="py-1 pr-3 text-right font-normal">Videos</th>
                <th className="py-1 font-normal">Source</th>
              </tr>
            </thead>
            <tbody>
              {s.seasons.map((x) => (
                <tr key={x.anilistId ?? x.localId} className="border-t border-white/5">
                  <td className="py-1 pr-3 text-mist/60">{x.number ?? "–"}</td>
                  <td className="py-1 pr-3">
                    <Pill tone={KIND_TONE[x.kind]}>{x.kind}</Pill>
                  </td>
                  <td className="py-1 pr-3 text-white">
                    {x.native ?? x.title}
                    {x.native && x.title !== x.native && <span className="ml-2 text-mist/50">{x.title}</span>}
                  </td>
                  <td className="py-1 pr-3 text-mist/60">{x.startsOn ?? "?"}</td>
                  <td className={`py-1 pr-3 text-right ${x.videos ? "text-jade" : "text-mist/40"}`}>{x.videos}</td>
                  <td className="py-1 text-mist/60">
                    {x.anilistId ? (
                      <Link href={`/anime/${x.anilistId}`} className="hover:text-white">
                        AniList {x.anilistId}
                      </Link>
                    ) : (
                      <Link href={`/anime/${x.localId}`} className="hover:text-white">
                        Yunhai {x.localId}
                      </Link>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </li>
  );
}

const MISMATCH = {
  "wrong-season": "Linked to another page's episode",
  "wrong-number": "Linked to another episode number",
  "no-page": "Page isn't in the model",
} as const;

/** Step 7: the old columns (page id + episode) must keep agreeing with episode_id. */
function ConsistencyPanel({ report: r }: { report: ConsistencyReport | null }) {
  return (
    <Panel
      title="Episode links check"
      desc="Each video's page id and episode number (what the site plays from) against the episode it's linked to in the shows model."
    >
      {r == null ? (
        <p className="text-sm text-gold">Couldn&apos;t read the video rows just now.</p>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-mist/70">
            {r.linked.toLocaleString("en-GB")} linked videos checked
            {r.unlinked ? `, ${r.unlinked} not linked yet` : ""}.{" "}
            {r.mismatches.length === 0 ? (
              <span className="text-jade">All agree.</span>
            ) : (
              <span className="text-gold">
                {r.mismatches.length} {r.mismatches.length === 1 ? "disagrees" : "disagree"}.
              </span>
            )}
          </p>
          {r.mismatches.length > 0 && (
            <>
              <table className="w-full text-left text-sm">
                <thead className="text-xs text-mist/45">
                  <tr>
                    <th className="py-1 pr-3 font-normal">Page · episode</th>
                    <th className="py-1 pr-3 font-normal">Problem</th>
                    <th className="py-1 pr-3 font-normal">Linked to</th>
                    <th className="py-1 font-normal">Should be in season</th>
                  </tr>
                </thead>
                <tbody>
                  {r.mismatches.slice(0, 100).map((m) => (
                    <tr key={m.id} className="border-t border-white/5">
                      <td className="py-1 pr-3">
                        <Link href={`/anime/${m.mediaId}`} className="text-white hover:text-jade">
                          #{m.mediaId} · ep {m.episode}
                        </Link>
                      </td>
                      <td className="py-1 pr-3">
                        <Pill tone="gold">{MISMATCH[m.kind]}</Pill>
                      </td>
                      <td className="py-1 pr-3 text-mist/60">
                        season {m.linkedSeason ?? "?"} · ep {m.linkedNumber ?? "?"}
                      </td>
                      <td className="py-1 text-mist/60">{m.expectedSeason ?? "none"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {r.mismatches.length > 100 && <p className="text-sm text-mist/55">First 100 shown.</p>}
              <FixModelLinksButton count={r.mismatches.length} />
            </>
          )}
        </div>
      )}
    </Panel>
  );
}
