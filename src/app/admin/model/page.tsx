import Link from "next/link";
import { Suspense } from "react";
import { requireAdmin } from "@/lib/auth";
import { waitingPages } from "@/lib/model/link";
import { checkConsistency, type ConsistencyReport } from "@/lib/model/consistency";
import { FixModelLinksButton, ModelShowEditor } from "../forms";
import { buildProposal, type ProposedShow } from "@/lib/model/propose";
import { getAllModelShows, showName, type ModelShow } from "@/lib/model/read";
import { normName } from "@/lib/importer/parse";
import { Cover, Pager, pageParam, Panel, Pill, Stat } from "../ui";

export const metadata = { title: "Shows & seasons · Admin", robots: { index: false } };
/** The first build walks AniList slowly on purpose (about a minute, longer when AniList is busy); cached for an hour after. */
export const maxDuration = 300;

type Params = { view?: string; q?: string; page?: string; check?: string; proposal?: string; pview?: string };

/**
 * The saved shows and seasons (one cached database read), the videos not in them yet, and the episode links
 * check (step 7, run on demand). The old AniList grouping proposal from step 2 is still one link away, slow.
 * See docs/data-model-plan.md.
 */
export default function ModelPage({ searchParams }: { searchParams: Promise<Params> }) {
  return (
    <main className="mx-auto mt-8 max-w-[1100px] px-3 sm:px-6">
      <Suspense fallback={<p className="text-mist/50">Loading shows…</p>}>
        <Shows searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

const SAVED_VIEWS = {
  all: "All",
  noEnglish: "No English name",
  multi: "More than one season",
} as const;
type SavedView = keyof typeof SAVED_VIEWS;
const PER_PAGE = 30;

async function Shows({ searchParams }: { searchParams: Promise<Params> }) {
  await requireAdmin();
  const sp = await searchParams;
  if (sp.proposal === "1") return <Model searchParams={searchParams} />;
  const view: SavedView = sp.view && Object.hasOwn(SAVED_VIEWS, sp.view) ? (sp.view as SavedView) : "all";
  const q = (sp.q ?? "").trim().slice(0, 100);
  const qKey = q ? normName(q) : "";
  const runCheck = sp.check === "1";
  const [shows, waiting, check] = await Promise.all([
    getAllModelShows(),
    waitingPages().catch(() => null),
    runCheck ? checkConsistency().catch(() => null) : undefined,
  ]);

  const matches = (s: ModelShow) =>
    !qKey ||
    s.slug.includes(q.toLowerCase()) ||
    [s.titleEn, s.titleZh, s.titlePinyin].some((t) => t && normName(t).includes(qKey)) ||
    s.seasons.some((x) => String(x.pageId) === q);
  const list = shows
    .filter(matches)
    .filter((s) => (view === "noEnglish" ? !s.titleEn : view === "multi" ? s.seasons.length > 1 : true))
    .sort((a, b) => showName(a).localeCompare(showName(b)));
  const pages = Math.max(1, Math.ceil(list.length / PER_PAGE));
  const page = pageParam(sp.page, pages);
  const shown = list.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  const href = (p: Partial<{ view: SavedView; page: number; check: boolean }>) => {
    const u = new URLSearchParams();
    const v = p.view ?? view;
    if (v !== "all") u.set("view", v);
    if (q) u.set("q", q);
    if ((p.page ?? 1) > 1) u.set("page", String(p.page));
    if (p.check ?? runCheck) u.set("check", "1");
    const qs = u.toString();
    return `/admin/model${qs ? `?${qs}` : ""}`;
  };
  const seasons = shows.reduce((n, s) => n + s.seasons.length, 0);

  return (
    <div className="space-y-6">
      <Panel
        title="Shows & seasons"
        desc={
          <>
            The shows as saved on Yunhai. The{" "}
            <Link href="/admin/model?proposal=1" className="text-jade hover:text-white">
              AniList grouping proposal
            </Link>{" "}
            from step 2 is still there for reference (slow: it walks AniList, about a minute when not cached).
          </>
        }
      >
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Shows" value={shows.length} />
          <Stat label="Seasons, arcs, films" value={seasons} />
          <Stat
            label="No English name"
            value={shows.filter((s) => !s.titleEn).length}
            href={href({ view: "noEnglish", page: 1 })}
          />
          <Stat label="More than one season" value={shows.filter((s) => s.seasons.length > 1).length} href={href({ view: "multi", page: 1 })} />
        </div>
      </Panel>

      <Panel
        title="Not in the model yet"
        desc="Pages whose videos have no episode in the saved shows yet. They play as before."
      >
        <WaitingList waiting={waiting} />
      </Panel>

      {runCheck ? (
        <ConsistencyPanel report={check ?? null} />
      ) : (
        <Panel
          title="Episode links check"
          desc="Compares every video's page id and episode number with the episode it's linked to. Reads all video rows, so it runs only when asked."
        >
          <Link
            href={href({ check: true })}
            className="inline-block rounded-lg border border-jade/40 px-3 py-1.5 text-xs font-bold text-jade hover:bg-jade hover:text-ink"
          >
            Run the check
          </Link>
        </Panel>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {(Object.keys(SAVED_VIEWS) as SavedView[]).map((v) => (
          <Link
            key={v}
            href={href({ view: v, page: 1 })}
            aria-current={v === view ? "page" : undefined}
            className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${
              v === view ? "bg-jade text-ink" : "border border-white/10 text-mist/70 hover:text-white"
            }`}
          >
            {SAVED_VIEWS[v]}
          </Link>
        ))}
        <form className="ml-auto" action="/admin/model">
          {view !== "all" && <input type="hidden" name="view" value={view} />}
          <input
            name="q"
            defaultValue={q}
            placeholder="Find a show (any name, slug or page id)"
            aria-label="Find a show"
            className="w-72 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 text-sm text-white placeholder:text-mist/40"
          />
        </form>
      </div>
      <p className="text-sm text-mist/55">
        {list.length} {list.length === 1 ? "show" : "shows"}
      </p>
      <ul className="space-y-3">
        {shown.map((s) => (
          <SavedShowCard key={s.id} show={s} />
        ))}
      </ul>
      <Pager page={page} pages={pages} href={(n) => href({ page: n })} />
    </div>
  );
}

function WaitingList({ waiting }: { waiting: { mediaId: number; rows: number }[] | null }) {
  if (waiting == null) return <p className="text-sm text-gold">Couldn&apos;t read the video rows just now.</p>;
  if (!waiting.length) return <p className="text-sm text-jade">None: every video is linked to an episode.</p>;
  return (
    <ul className="flex flex-wrap gap-2 text-sm">
      {waiting.map((w) => (
        <li key={w.mediaId}>
          <Link href={`/anime/${w.mediaId}`} className="rounded-lg border border-white/10 px-2.5 py-1 text-mist/80 hover:text-white">
            #{w.mediaId} · {w.rows} {w.rows === 1 ? "video" : "videos"}
          </Link>
        </li>
      ))}
    </ul>
  );
}

function SavedShowCard({ show: s }: { show: ModelShow }) {
  return (
    <li className="glass rounded-2xl p-4">
      <div className="flex gap-4">
        <Cover src={s.posterUrl} w={48} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <Link href={`/donghua/${s.slug}`} className="font-display text-lg font-bold text-white hover:text-jade">
              {showName(s)}
            </Link>
            <span className="text-mist/70">{s.titleZh}</span>
            <code className="text-xs text-mist/50">/donghua/{s.slug}</code>
            {s.status && <Pill tone={s.status === "airing" ? "jade" : "mist"}>{s.status}</Pill>}
            {!s.titleEn && <Pill tone="gold">No English name</Pill>}
          </div>
          <ul className="mt-2 flex flex-wrap gap-1.5 text-xs">
            {s.seasons.map((x) => (
              <li key={x.id}>
                {x.pageId ? (
                  <Link
                    href={`/admin/show/${x.pageId}`}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-2 py-1 text-mist/75 hover:text-white"
                  >
                    <Pill tone={KIND_TONE[x.kind]}>{x.kind === "season" ? `S${x.number ?? "?"}` : x.kind}</Pill>
                    {x.kind !== "season" && x.title}
                    <span className={x.episodes ? "text-jade" : "text-mist/40"}>{x.episodes} eps</span>
                  </Link>
                ) : (
                  <span className="text-mist/50">{x.title ?? x.kind}</span>
                )}
              </li>
            ))}
          </ul>
          <ModelShowEditor
            key={`${s.titleEn}|${s.titleZh}|${s.titlePinyin}|${s.status}|${s.posterUrl}`}
            show={{
              id: s.id,
              titleEn: s.titleEn,
              titleZh: s.titleZh,
              titlePinyin: s.titlePinyin,
              status: s.status,
              posterUrl: s.posterUrl,
            }}
          />
        </div>
      </div>
    </li>
  );
}

const VIEWS = {
  flagged: "Needs a look",
  multi: "More than one season",
  all: "All",
} as const;
type View = keyof typeof VIEWS;

/** The step 2 review: AniList's sequel links grouped into proposed shows. Read-only, slow when not cached. */
async function Model({ searchParams }: { searchParams: Promise<Params> }) {
  await requireAdmin();
  const sp = await searchParams;
  const view: View = sp.pview && Object.hasOwn(VIEWS, sp.pview) ? (sp.pview as View) : "flagged";
  const q = (sp.q ?? "").trim().toLowerCase().slice(0, 100);
  const p = await buildProposal();

  const shown = p.shows.filter((s) => {
    if (q && !matches(s, q)) return false;
    if (view === "flagged") return s.flags.some((f) => !INFO_ONLY.test(f));
    if (view === "multi") return s.seasons.length > 1;
    return true;
  });
  const pages = Math.max(1, Math.ceil(shown.length / PER_PAGE));
  const page = pageParam(sp.page, pages);

  return (
    <div className="space-y-6">
      <p className="text-sm">
        <Link href="/admin/model" className="text-jade hover:text-white">
          ← Saved shows
        </Link>
      </p>
      <Panel
        title="AniList grouping proposal"
        desc={
          <>
            Proposed grouping from AniList&apos;s sequel links (step 2), for reference. <strong>Nothing is saved from this page.</strong>{" "}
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

      <div className="flex flex-wrap items-center gap-2">
        {(Object.keys(VIEWS) as View[]).map((v) => (
          <Link
            key={v}
            href={{ query: { proposal: "1", pview: v, ...(q ? { q } : {}) } }}
            aria-current={v === view ? "page" : undefined}
            className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${
              v === view ? "bg-jade text-ink" : "border border-white/10 text-mist/70 hover:text-white"
            }`}
          >
            {VIEWS[v]}
          </Link>
        ))}
        <form className="ml-auto" action="/admin/model">
          <input type="hidden" name="proposal" value="1" />
          <input type="hidden" name="pview" value={view} />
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
        {shown.slice((page - 1) * PER_PAGE, page * PER_PAGE).map((s) => (
          <ShowCard key={s.key} show={s} />
        ))}
      </ul>
      <Pager
        page={page}
        pages={pages}
        href={(n) => {
          const u = new URLSearchParams({ proposal: "1", pview: view });
          if (q) u.set("q", q);
          if (n > 1) u.set("page", String(n));
          return `/admin/model?${u}`;
        }}
      />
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
