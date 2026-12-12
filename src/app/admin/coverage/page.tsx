import Link from "next/link";
import { Suspense } from "react";
import { getHomeData, type Media } from "@/lib/anilist";
import { requireAdmin } from "@/lib/auth";
import { titleOf } from "@/lib/format";
import { getStore, nowSeconds, type Store } from "@/lib/store";
import {
  adminDataEnabled,
  getMediaMany,
  ranges,
  slimSources,
  type SlimSource,
} from "@/lib/admin-data";
import { Cover, Pager, pageParam, Panel, Pill, Stat } from "../ui";

export const metadata = { title: "Coverage · Admin", robots: { index: false } };

const PER_PAGE = 30;

export default function CoveragePage(props: PageProps<"/admin/coverage">) {
  return (
    <main className="mx-auto mt-8 max-w-[1100px] px-3 sm:px-6">
      <Suspense fallback={<p className="text-mist/50">Loading…</p>}>
        <Coverage searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}

/** Latest episode that has aired, in this site's numbering; null if we can't tell. */
function latestAired(m: Media, store: Store, now: number): number | null {
  const s = store.shows[m.id];
  const offset = s?.offset ?? 0;
  if (s?.schedule) {
    const { anchorAt, anchorEpisode, intervalDays } = s.schedule;
    return (
      anchorEpisode + Math.floor((now - anchorAt) / (intervalDays * 86400))
    );
  }
  if (m.nextAiringEpisode) return m.nextAiringEpisode.episode - 1 + offset;
  if (m.status === "FINISHED" && m.episodes) return m.episodes + offset;
  return null;
}

async function Coverage({
  searchParams,
}: {
  searchParams: PageProps<"/admin/coverage">["searchParams"];
}) {
  await requireAdmin();
  const sp = await searchParams;
  if (!adminDataEnabled)
    return (
      <p className="text-gold">Add SUPABASE_SECRET_KEY to .env.local first.</p>
    );
  const [sources, store, home] = await Promise.all([
    slimSources(),
    getStore(),
    getHomeData(),
  ]);
  const tracked = new Set(
    Object.entries(store.shows)
      .filter(([, v]) => v.tracked)
      .map(([k]) => Number(k)),
  );
  const followed = new Set([...sources.map((s) => s.media_id), ...tracked]);
  const ids = [
    ...followed,
    ...Object.keys(store.shows).map(Number),
    ...home.releasing.map((m) => m.id),
  ];
  const media = await getMediaMany(ids);
  const now = nowSeconds();
  const byShow = new Map<number, SlimSource[]>();
  for (const s of sources) {
    const list = byShow.get(s.media_id);
    if (list) list.push(s);
    else byShow.set(s.media_id, [s]);
  }

  const rows = [...media.values()].map((m) => {
    const offset = store.shows[m.id]?.offset ?? 0;
    const mine = byShow.get(m.id) ?? [];
    const on = new Set(mine.filter((s) => s.is_active).map((s) => s.episode));
    const offOnly = new Set(
      mine
        .filter((s) => !s.is_active && !on.has(s.episode))
        .map((s) => s.episode),
    );
    const latest =
      latestAired(m, store, now) ??
      (mine.length ? Math.max(...mine.map((s) => s.episode)) : null);
    const first = offset + 1;
    const aired = latest && latest >= first ? latest - offset : 0;
    const missing: number[] = [];
    if (latest)
      for (let e = first; e <= latest; e++) if (!on.has(e)) missing.push(e);
    const covered = latest
      ? [...on].filter((e) => e >= first && e <= latest).length
      : on.size;
    return {
      m,
      latest,
      aired,
      missing,
      covered,
      offOnly: [...offOnly],
      followed: followed.has(m.id),
      tracked: tracked.has(m.id),
    };
  });

  const mine = rows
    .filter((r) => r.followed)
    .sort(
      (a, b) =>
        b.missing.length - a.missing.length ||
        titleOf(a.m).localeCompare(titleOf(b.m)),
    );
  const notStarted = rows
    .filter((r) => !r.followed && r.m.status === "RELEASING")
    .sort((a, b) => (b.m.popularity ?? 0) - (a.m.popularity ?? 0));

  const totalMissing = mine.reduce((n, r) => n + r.missing.length, 0);
  const pages = Math.max(1, Math.ceil(mine.length / PER_PAGE));
  const page = pageParam(sp.page, pages);
  const shown = mine.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  const complete = mine.filter((r) => r.aired && !r.missing.length).length;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat
          label="Your shows"
          value={mine.length}
          note={`${tracked.size} tracked`}
        />
        <Stat
          label="Fully covered"
          value={complete}
          note="Every aired episode has a server"
        />
        <Stat
          label="Episodes missing"
          value={
            <span className={totalMissing ? "text-gold" : undefined}>
              {totalMissing}
            </span>
          }
          note="Aired, but no working server"
        />
        <Stat label="Ongoing, not started" value={notStarted.length} />
      </div>

      <Panel
        title="Your shows"
        desc="Shows with at least one server, plus any you track (“+ Track on Coverage” on a show's page). Most missing first. “Aired” uses AniList's schedule, or yours if you set one."
      >
        {mine.length ? (
          <ul className="space-y-2">
            {shown.map((r) => {
              const next = r.missing.at(-1);
              const pct = r.aired
                ? Math.round((r.covered / r.aired) * 100)
                : 100;
              return (
                <li
                  key={r.m.id}
                  className="flex flex-wrap items-center gap-3 rounded-xl border border-white/[0.06] bg-black/20 p-3"
                >
                  <Cover src={r.m.coverImage.large} w={36} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/admin/show/${r.m.id}#servers`}
                        className="truncate font-semibold text-white/90 hover:text-jade"
                      >
                        {titleOf(r.m)}
                      </Link>
                      {r.aired > 0 && !r.missing.length && (
                        <Pill tone="jade">Complete</Pill>
                      )}
                      {r.latest == null && (
                        <Pill tone="gold">Air dates unknown</Pill>
                      )}
                      {r.tracked && <Pill>Tracked</Pill>}
                    </div>
                    <div className="mt-1.5 flex items-center gap-2">
                      <div className="h-1.5 w-40 rounded-full bg-white/[0.06]">
                        <div
                          className="h-full rounded-full bg-jade/70"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span className="text-xs text-mist/60">
                        {r.covered} of {r.aired} aired episodes
                        {r.latest ? ` (up to ep ${r.latest})` : ""}
                      </span>
                    </div>
                    {r.missing.length > 0 && (
                      <p className="mt-1 text-xs text-mist/55">
                        <span className="text-gold">Missing:</span>{" "}
                        {ranges(r.missing)}
                      </p>
                    )}
                    {r.offOnly.length > 0 && (
                      <p className="mt-0.5 text-xs text-mist/45">
                        Only switched-off servers: {ranges(r.offOnly)}
                      </p>
                    )}
                  </div>
                  {next != null && (
                    <Link
                      href={`/admin/show/${r.m.id}?ep=${next}#servers`}
                      className="rounded-lg border border-jade/40 px-3 py-1.5 text-xs font-bold text-jade hover:bg-jade hover:text-ink"
                    >
                      Add ep {next} →
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-mist/50">
            No servers yet. Start with a show below.
          </p>
        )}
        <Pager
          page={page}
          pages={pages}
          href={(n) => (n > 1 ? `/admin/coverage?page=${n}` : "/admin/coverage")}
        />
      </Panel>

      <Panel
        title="Ongoing, no servers yet"
        desc="Donghua AniList lists as airing, most popular first. AniList misses some: find those under Overview → Find a show and track them."
      >
        <div className="grid gap-2 sm:grid-cols-2">
          {notStarted.map((r) => (
            <Link
              key={r.m.id}
              href={`/admin/show/${r.m.id}${r.latest ? `?ep=${r.latest}` : ""}#servers`}
              className="group flex items-center gap-3 rounded-xl border border-white/[0.06] bg-black/20 p-2 pr-4 transition hover:border-jade/40"
            >
              <Cover src={r.m.coverImage.large} w={28} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-white/90 group-hover:text-jade">
                  {titleOf(r.m)}
                </span>
                <span className="text-xs text-mist/50">
                  {r.latest
                    ? `${r.aired} episodes aired · latest ep ${r.latest}`
                    : "Air dates unknown"}
                </span>
              </span>
              <span className="text-xs text-mist/40 group-hover:text-jade">
                Start →
              </span>
            </Link>
          ))}
        </div>
      </Panel>
    </div>
  );
}
