import Image from "next/image";
import Link from "next/link";
import Form from "next/form";
import { Suspense } from "react";
import {
  getHomeData,
  getMediaBatch,
  searchMedia,
  type Media,
} from "@/lib/anilist";
import { requireAdmin } from "@/lib/auth";
import { getStore, nowSeconds } from "@/lib/store";
import { titleOf } from "@/lib/format";
import { SectionTitle } from "@/components/ui";
import { inputCls } from "./forms";
import { countItems, readRuns, readSettings } from "@/lib/importer/state";
import { Bars, Pager, pageParam, Panel, SetupNote, Stat } from "./ui";
import {
  adminDataEnabled,
  allBookmarks,
  allHistory,
  daysAgo,
  listUsers,
  slimSources,
} from "@/lib/admin-data";
import { PROVIDER_META } from "@/lib/providers/meta";

export const metadata = { title: "Admin", robots: { index: false } };
const EDITS_PER_PAGE = 24;

export default function AdminPage(props: PageProps<"/admin">) {
  return (
    <main className="mx-auto mt-10 max-w-[1100px] px-3 sm:px-6">
      <Suspense fallback={<p className="text-mist/50">Loading…</p>}>
        <Dashboard searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}

function Row({
  m,
  note,
}: {
  m: Pick<Media, "id" | "title" | "coverImage">;
  note?: React.ReactNode;
}) {
  return (
    <Link
      href={`/admin/show/${m.id}`}
      className="group flex items-center gap-3 rounded-xl border border-white/[0.06] bg-black/20 p-2 pr-4 transition hover:border-jade/40"
    >
      <div className="cut-corner-sm relative h-[56px] w-[40px] shrink-0 overflow-hidden">
        {m.coverImage.large && (
          <Image
            src={m.coverImage.large}
            alt=""
            fill
            sizes="40px"
            className="object-cover"
          />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-white/90 group-hover:text-jade">
          {titleOf(m)}
        </p>
        {note && <p className="text-xs text-mist/50">{note}</p>}
      </div>
      <span className="text-xs text-mist/40 group-hover:text-jade">Edit →</span>
    </Link>
  );
}

async function Dashboard({
  searchParams,
}: {
  searchParams: PageProps<"/admin">["searchParams"];
}) {
  await requireAdmin();
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 80) : "";

  const [home, store, slim] = await Promise.all([
    getHomeData(),
    getStore(),
    adminDataEnabled ? slimSources().catch(() => []) : [],
  ]);
  const sourceCounts: Record<number, number> = {};
  for (const r of slim) sourceCounts[r.media_id] = (sourceCounts[r.media_id] ?? 0) + 1;
  // your own edits (schedule, offset) first, then the shows with the most servers; 24 per page
  const edited = (id: number) => Boolean(store.shows[id]?.schedule || store.shows[id]?.offset);
  const curatedIds = [
    ...new Set([...Object.keys(store.shows), ...Object.keys(sourceCounts)]),
  ]
    .map(Number)
    .sort((a, b) => Number(edited(b)) - Number(edited(a)) || (sourceCounts[b] ?? 0) - (sourceCounts[a] ?? 0) || a - b);
  const editPages = Math.max(1, Math.ceil(curatedIds.length / EDITS_PER_PAGE));
  const editPage = pageParam(sp.edits, editPages);
  const shownIds = curatedIds.slice((editPage - 1) * EDITS_PER_PAGE, editPage * EDITS_PER_PAGE);
  const byId = new Map((await getMediaBatch(shownIds)).map((m) => [m.id, m]));
  const curated = shownIds.map((id) => byId.get(id)).filter((m): m is Media => Boolean(m));
  const needsTimes = home.releasing.filter(
    (m) => !m.nextAiringEpisode && !store.shows[m.id]?.schedule,
  );
  const results = q ? await searchMedia(q, "") : [];

  return (
    <div className="space-y-12">
      <div className="flex items-center justify-between">
        <SectionTitle
          glyph="管"
          title="Admin"
          sub="Schedules, episode numbers and video servers"
        />
      </div>

      <Suspense fallback={<p className="text-sm text-mist/50">Counting…</p>}>
        <Overview />
      </Suspense>

      <section className="glass rounded-2xl p-5">
        <h2 className="mb-3 font-display text-xl font-bold text-white">
          Find a show
        </h2>
        <Form action="/admin" className="flex gap-3">
          <input
            name="q"
            defaultValue={q}
            placeholder="Search AniList, e.g. Shrouding the Heavens"
            className={inputCls}
          />
          <button className="cut-corner-sm bg-jade px-4 text-sm font-bold text-ink">
            Search
          </button>
        </Form>
        {q && (
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            {results.length ? (
              results
                .slice(0, 12)
                .map((m) => <Row key={m.id} m={m} note={m.seasonYear ?? ""} />)
            ) : (
              <p className="text-sm text-mist/50">No matches.</p>
            )}
          </div>
        )}
      </section>

      <section>
        <h2 className="mb-1 font-display text-2xl font-bold text-white">
          Missing air times
        </h2>
        <p className="mb-4 text-sm text-mist/55">
          Ongoing donghua where AniList has no upcoming episode. They won&apos;t
          appear in the weekly schedule until you add one.
        </p>
        <div className="grid gap-2 sm:grid-cols-2">
          {needsTimes.length ? (
            needsTimes.map((m) => (
              <Row
                key={m.id}
                m={m}
                note={m.episodes ? `${m.episodes} episodes planned` : "Ongoing"}
              />
            ))
          ) : (
            <p className="text-sm text-mist/50">
              Every ongoing show has a time. Nice.
            </p>
          )}
        </div>
      </section>

      <section id="edits">
        <h2 className="mb-1 font-display text-2xl font-bold text-white">
          Your edits
        </h2>
        <p className="mb-4 text-sm text-mist/55">
          {curatedIds.length} shows: manual schedules and offsets first, then
          the most servers.
        </p>
        <div className="grid gap-2 sm:grid-cols-2">
          {curated.length ? (
            curated.map((m) => {
              const s = store.shows[m.id];
              const parts = [
                s?.schedule && "manual schedule",
                s?.offset && `offset +${s.offset}`,
                sourceCounts[m.id] &&
                  `${sourceCounts[m.id]} video ${sourceCounts[m.id] === 1 ? "server" : "servers"}`,
              ].filter(Boolean);
              return <Row key={m.id} m={m} note={parts.join(" · ")} />;
            })
          ) : (
            <p className="text-sm text-mist/50">
              Nothing yet. Pick a show above to start.
            </p>
          )}
        </div>
        <Pager
          page={editPage}
          pages={editPages}
          href={(n) => {
            const u = new URLSearchParams();
            if (q) u.set("q", q);
            if (n > 1) u.set("edits", String(n));
            const qs = u.toString();
            return `/admin${qs ? `?${qs}` : ""}#edits`;
          }}
        />
      </section>
    </div>
  );
}

/** Site numbers at a glance. Only signed-in activity is stored; guests keep theirs in their own browser. */
async function Overview() {
  if (!adminDataEnabled)
    return (
      <p className="text-sm text-gold">
        Add SUPABASE_SECRET_KEY to .env.local to see site numbers.
      </p>
    );
  let data;
  try {
    data = await Promise.all([
      listUsers(),
      allBookmarks(),
      allHistory(),
      slimSources(),
    ]);
  } catch (e) {
    return <SetupNote error={e} />;
  }
  const [users, bookmarks, history, sources] = data;
  // import notifications: new episodes since the import page was last opened (counted by the database)
  const imports = await readSettings()
    .then(async (settings) => {
      const [newEpisodes, toReview, { runs }] = await Promise.all([
        countItems("added", { since: settings.seenAt }),
        countItems("pending"),
        readRuns(),
      ]);
      return { newEpisodes, toReview, lastImport: runs.at(-1) };
    })
    .catch(() => null);
  const { newEpisodes = 0, toReview = 0, lastImport = undefined } = imports ?? {};

  const newWeek = users.filter((u) => daysAgo(u.createdAt) <= 7).length;
  const activeWeek = users.filter((u) => daysAgo(u.lastSignInAt) <= 7).length;
  const watchedWeek = history.filter((h) => daysAgo(h.updated_at) <= 7).length;
  const active = sources.filter((s) => s.is_active);
  const episodes = new Set(active.map((s) => `${s.media_id}:${s.episode}`))
    .size;
  const shows = new Set(active.map((s) => s.media_id)).size;

  const top = (
    rows: { media_id: number; title: string; cover: string | null }[],
  ) => {
    const m = new Map<
      number,
      { title: string; cover: string | null; n: number }
    >();
    for (const r of rows) {
      const cur = m.get(r.media_id);
      if (cur) cur.n++;
      else m.set(r.media_id, { title: r.title, cover: r.cover, n: 1 });
    }
    return [...m.entries()]
      .sort((a, b) => b[1].n - a[1].n)
      .slice(0, 8)
      .map(([id, v]) => ({
        key: id,
        label: v.title,
        value: v.n,
        cover: v.cover,
        href: `/admin/show/${id}`,
      }));
  };

  const byProvider = Object.entries(
    sources.reduce<Record<string, number>>(
      (acc, s) => ((acc[s.provider] = (acc[s.provider] ?? 0) + 1), acc),
      {},
    ),
  )
    .sort((a, b) => b[1] - a[1])
    .map(([p, n]) => ({
      key: p,
      label: PROVIDER_META[p as keyof typeof PROVIDER_META]?.name ?? p,
      value: n,
    }));

  // sign-ups per day, last 14 days
  const days = Array.from({ length: 14 }, (_, i) => {
    const d = new Date((nowSeconds() - (13 - i) * 86400) * 1000);
    return d.toISOString().slice(0, 10);
  });
  const perDay = days.map(
    (d) => users.filter((u) => u.createdAt.slice(0, 10) === d).length,
  );
  const maxDay = Math.max(1, ...perDay);

  return (
    <div className="space-y-4">
      {imports && (
        <Link
          href="/admin/import"
          className="glass flex flex-wrap items-center gap-x-4 gap-y-1 rounded-2xl px-4 py-3 text-sm transition hover:border-jade/40"
        >
          <span className="font-semibold text-white">Import</span>
          <span className={newEpisodes ? "text-jade" : "text-mist/60"}>
            {newEpisodes} new episode{newEpisodes === 1 ? "" : "s"} since your
            last visit
          </span>
          <span className={toReview ? "text-gold" : "text-mist/60"}>
            {toReview} to review
          </span>
          {lastImport && (
            <span
              className={
                lastImport.errors.length ? "text-cinnabar" : "text-mist/50"
              }
            >
              last run {lastImport.errors.length ? "had problems" : "ok"}
            </span>
          )}
        </Link>
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat
          label="Users"
          value={users.length}
          note={`+${newWeek} this week · ${activeWeek} signed in this week`}
          href="/admin/users"
        />
        <Stat
          label="Bookmarks"
          value={bookmarks.length}
          note={`${new Set(bookmarks.map((b) => b.user_id)).size} users have a list`}
        />
        <Stat
          label="Shows watched"
          value={history.length}
          note={`${watchedWeek} watched in the last 7 days`}
        />
        <Stat
          label="Episode servers"
          value={active.length}
          note={`${episodes} episodes · ${shows} shows${sources.length > active.length ? ` · ${sources.length - active.length} off` : ""}`}
          href="/admin/servers"
        />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <Panel title="Most bookmarked">
          <Bars rows={top(bookmarks)} />
        </Panel>
        <Panel
          title="Most watched"
          desc="Signed-in users who opened an episode."
        >
          <Bars rows={top(history)} />
        </Panel>
        <Panel title="Sign-ups" desc="New accounts per day, last 14 days.">
          <div className="flex h-28 items-end gap-1.5">
            {perDay.map((n, i) => (
              <div
                key={days[i]}
                className="flex flex-1 flex-col items-center gap-1"
                title={`${days[i]}: ${n}`}
              >
                <span className="text-[10px] tabular-nums text-mist/50">
                  {n || ""}
                </span>
                <div
                  className="w-full rounded-t bg-gold/60"
                  style={{ height: `${(n / maxDay) * 80 + 2}px` }}
                />
              </div>
            ))}
          </div>
          <div className="mt-1 flex justify-between text-[10px] text-mist/40">
            <span>{days[0].slice(5)}</span>
            <span>today</span>
          </div>
        </Panel>
        <Panel title="Servers by provider">
          <Bars rows={byProvider} />
        </Panel>
      </div>
      <p className="text-xs text-mist/40">
        Guests aren&apos;t counted: their bookmarks and history stay in their
        own browser.
      </p>
    </div>
  );
}
