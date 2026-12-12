import Link from "next/link";
import { Suspense } from "react";
import { requireAdmin } from "@/lib/auth";
import { pageNames, relative, slimSources } from "@/lib/admin-data";
import { IMPORT_CHANNELS } from "@/lib/importer/channels";
import { hasYoutubeKey } from "@/lib/importer";
import {
  allItemsWith,
  countItems,
  listItems,
  readRuns,
  readInstant,
  readLastRecheck,
  readSettings,
  readSubscriptions,
  type ImportItem,
} from "@/lib/importer/state";
import {
  rejectGroup,
  rejectImport,
  setRecheckApply,
  stopAutoPublish,
} from "../actions";
import { callbackUrl } from "@/lib/importer/websub";
import { shiftKey } from "@/lib/importer";
import { normName, parseTitleFor } from "@/lib/importer/parse";
import {
  ApproveImportForm,
  ApproveShownButton,
  ApproveAllButton,
  GroupApproveForms,
  MakeLocalShowForm,
  SubscribeAlertsButton,
  MarkImportSeen,
  RecheckButtons,
  RunImportButton,
} from "../forms";
import { Pager, pageParam, Panel, Pill, Stat } from "../ui";
import { guessEnglish } from "@/lib/importer/local";

export const metadata = { title: "Import · Admin", robots: { index: false } };

export default function ImportPage(props: PageProps<"/admin/import">) {
  return (
    <main className="mx-auto mt-8 max-w-[1100px] px-3 sm:px-6">
      <Suspense fallback={<p className="text-mist/50">Loading…</p>}>
        <Importer searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}

/** Is this lease still running? (outside components: reading the clock isn't allowed during render) */
const stillValid = (until: string) => Date.parse(until) > Date.now();
const yt = (id: string) => `https://www.youtube.com/watch?v=${id}`;
const byNewest = (a: ImportItem, b: ImportItem) =>
  (b.publishedAt ?? "").localeCompare(a.publishedAt ?? "");
/** "Approve all" adds up to a few hundred videos in one go. */
export const maxDuration = 300;
const PER_PAGE = 50;
const GROUPS_PER_PAGE = 20;
/** Recently added and skipped uploads, per page. */
const LIST_PER_PAGE = 40;
const WOULD_ADD = "Review-only channel";
const WALKED = "Numbered straight through";
const VIEWS = {
  shows: "By show",
  all: "All",
  would: "Would add (review-only)",
  walk: "Numbered straight through",
  unmatched: "No AniList match",
  other: "Other questions",
} as const;
type View = keyof typeof VIEWS;

async function Importer({
  searchParams,
}: {
  searchParams: PageProps<"/admin/import">["searchParams"];
}) {
  await requireAdmin();
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) =>
    (Array.isArray(v) ? v[0] : v) ?? "";
  // Only the review queue is read whole (it's grouped and filtered here); everything else is a count from the
  // database or one page of a list. There are 35,000+ items, mostly added or skipped.
  const settings = await readSettings();
  const seenAt = settings.seenAt;
  const STATUSES = ["added", "pending", "waiting", "skipped"] as const;
  const addedPage = pageParam(sp.added);
  const skippedPage = pageParam(sp.skipped);
  const [
    s,
    lastRecheck,
    sources,
    instant,
    subs,
    pendingAll,
    waiting,
    added,
    skipped,
    newAdded,
    newAddedCount,
    channelCounts,
  ] = await Promise.all([
    readRuns(),
    readLastRecheck(),
    slimSources().catch(() => []),
    readInstant(),
    readSubscriptions(IMPORT_CHANNELS.map((c) => c.id)),
    allItemsWith("pending"),
    listItems("waiting", 40),
    listItems("added", LIST_PER_PAGE, null, (addedPage - 1) * LIST_PER_PAGE),
    listItems("skipped", LIST_PER_PAGE, null, (skippedPage - 1) * LIST_PER_PAGE),
    listItems("added", 30, seenAt),
    countItems("added", { since: seenAt }),
    Promise.all(
      IMPORT_CHANNELS.map(async (c) => {
        const n = await Promise.all(STATUSES.map((st) => countItems(st, { channel: c.id })));
        return [c.id, Object.fromEntries(STATUSES.map((st, k) => [st, n[k]]))] as const;
      }),
    ),
  ]);
  const counts = new Map(channelCounts);
  const total = (st: (typeof STATUSES)[number]) =>
    channelCounts.reduce((n, [, c]) => n + c[st], 0);
  const pending = pendingAll.sort(byNewest);
  const key = hasYoutubeKey();
  const lastRun = s.runs.at(-1);
  const channel = (id: string) =>
    IMPORT_CHANNELS.find((c) => c.id === id)?.name ?? id;
  const isNew = (i: ImportItem) => !seenAt || i.updatedAt > seenAt;
  const newPending = pending.filter(isNew);
  const listHref = (k: "added" | "skipped", n: number) => {
    const u = new URLSearchParams();
    for (const [name, v] of Object.entries(sp))
      if (typeof v === "string" && name !== k) u.set(name, v);
    if (n > 1) u.set(k, String(n));
    const qs = u.toString();
    return `/admin/import${qs ? `?${qs}` : ""}#${k}`;
  };

  // ── review list: filter by channel and kind, 50 per page ──
  const chFilter = one(sp.channel);
  const view = (one(sp.view) in VIEWS ? one(sp.view) : "all") as View;
  const kindOf = (i: ImportItem): View =>
    i.reason?.startsWith(WOULD_ADD)
      ? "would"
      : i.reason?.startsWith(WALKED)
        ? "walk"
        : !i.mediaId
          ? "unmatched"
          : "other";
  const q = one(sp.q).trim();
  const qKey = q ? normName(q) : "";
  const filtered = pending.filter(
    (i) =>
      (!chFilter || i.channelId === chFilter) &&
      (!qKey ||
        (i.name && normName(i.name).includes(qKey)) ||
        (i.showTitle ?? "").toLowerCase().includes(q.toLowerCase())) &&
      (view === "all" || view === "shows" || kindOf(i) === view),
  );

  // ── "By show": one card per show name and channel, biggest first ──
  type Group = {
    key: string;
    channelId: string;
    name: string;
    items: ImportItem[];
  };
  const groupMap = new Map<string, Group>();
  let unnamed = 0;
  if (view === "shows")
    for (const i of filtered) {
      if (!i.name) {
        unnamed++;
        continue;
      }
      const k = `${i.channelId}|${normName(i.name)}`;
      const g = groupMap.get(k) ?? {
        key: k,
        channelId: i.channelId,
        name: i.name,
        items: [],
      };
      g.items.push(i);
      groupMap.set(k, g);
    }
  const allGroups = [...groupMap.values()].sort(
    (a, b) => b.items.length - a.items.length,
  );
  const rawEp = (i: ImportItem) => {
    const ch = IMPORT_CHANNELS.find((c) => c.id === i.channelId);
    if (ch && i.title) {
      const p = parseTitleFor(i.title, ch.parser);
      if (p.kind === "episode") return p.episode;
    }
    return i.episode ?? null;
  };
  const pages = Math.max(
    1,
    view === "shows"
      ? Math.ceil(allGroups.length / GROUPS_PER_PAGE)
      : Math.ceil(filtered.length / PER_PAGE),
  );
  const page = Math.min(pages, Math.max(1, Number(one(sp.page)) || 1));
  const shown =
    view === "shows"
      ? []
      : filtered.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  const groups = allGroups.slice(
    (page - 1) * GROUPS_PER_PAGE,
    page * GROUPS_PER_PAGE,
  );
  const href = (
    p: Partial<{ channel: string; view: string; page: number }>,
  ) => {
    const u = new URLSearchParams();
    const c = p.channel ?? chFilter;
    const v = p.view ?? view;
    if (c) u.set("channel", c);
    if (v !== "all") u.set("view", v);
    if (q) u.set("q", q);
    if ((p.page ?? 1) > 1) u.set("page", String(p.page));
    const qs = u.toString();
    return `/admin/import${qs ? `?${qs}` : ""}#review`;
  };

  // ── servers from two or more channels for the same episode ──
  const names = await pageNames([...new Set(sources.map((r) => r.media_id))]).catch(() => new Map());
  const titleOf = new Map<number, string>([...names].map(([id, v]) => [id, v.name]));
  const byEpisode = new Map<string, typeof sources>();
  for (const r of sources.filter((r) => r.provider === "youtube")) {
    const k = `${r.media_id}:${r.episode}`;
    byEpisode.set(k, [...(byEpisode.get(k) ?? []), r]);
  }
  const duplicates = [...byEpisode.values()]
    .filter((rows) => new Set(rows.map((r) => r.label)).size > 1)
    .sort((a, b) => b[0].created_at.localeCompare(a[0].created_at));
  const autoOff = sources.filter((r) => !r.is_active && r.off_reason);

  return (
    <div className="space-y-6">
      <MarkImportSeen />
      <Panel
        title="Import from official YouTube channels"
        desc="Full episodes posted by the platforms that own the shows become episode servers. Each upload is checked with YouTube first (public, embeddable, region blocks, made-for-kids, length). Trailers, previews, highlights and compilations are skipped. Anything uncertain, and every match from a review-only channel, waits below for you."
      >
        <div className="grid gap-4 md:grid-cols-[1fr_auto]">
          <div className="space-y-2 text-sm">
            <p className="text-mist/70">
              Mode:{" "}
              {key ? (
                <Pill tone="jade">YouTube API key: full back catalogue</Pill>
              ) : (
                <>
                  <Pill tone="gold">
                    No API key: newest ~15 uploads per channel
                  </Pill>{" "}
                  <span className="text-mist/50">
                    Add YOUTUBE_API_KEY to .env.local to import older episodes
                    too.
                  </span>
                </>
              )}
            </p>
            <p className="text-xs text-mist/45">
              {lastRun
                ? `Last run ${relative(lastRun.at)}: ${lastRun.seen} uploads looked at, ${lastRun.added} added, ${lastRun.pending} to review${lastRun.errors.length ? `, ${lastRun.errors.length} problem(s)` : ""}.`
                : "Never run yet."}
            </p>
          </div>
          <RunImportButton />
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-mist/45">
              <tr>
                <th className="py-1 pr-3 font-semibold">Channel</th>
                <th className="pr-3 font-semibold">Server name</th>
                <th className="pr-3 font-semibold">Publishing</th>
                <th className="pr-3 text-right font-semibold">Added</th>
                <th className="pr-3 text-right font-semibold">Review</th>
                <th className="pr-3 text-right font-semibold">Waiting</th>
                <th className="pr-3 text-right font-semibold">Skipped</th>
                <th className="font-semibold">Last run</th>
              </tr>
            </thead>
            <tbody className="text-mist/70">
              {IMPORT_CHANNELS.map((c) => {
                const n = (st: (typeof STATUSES)[number]) =>
                  counts.get(c.id)?.[st] ?? 0;
                const last = lastRun?.channels?.find((x) => x.id === c.id);
                return (
                  <tr key={c.id} className="border-t border-white/[0.06]">
                    <td className="py-1.5 pr-3">
                      <a
                        href={`https://www.youtube.com/${c.handle}`}
                        target="_blank"
                        rel="noreferrer"
                        className="text-white/85 hover:text-jade"
                      >
                        {c.name} ↗
                      </a>
                      {s.fullyImported.includes(c.id) && (
                        <span className="text-mist/40">
                          {" "}
                          · back catalogue read
                        </span>
                      )}
                    </td>
                    <td className="pr-3">{c.label}</td>
                    <td className="pr-3">
                      {c.reviewOnly ? (
                        <Pill tone="gold">review-only</Pill>
                      ) : (
                        <Pill tone="jade">automatic</Pill>
                      )}
                    </td>
                    <td className="pr-3 text-right">{n("added")}</td>
                    <td className="pr-3 text-right">
                      <Link
                        href={href({ channel: c.id, page: 1 })}
                        className="hover:text-jade"
                      >
                        {n("pending")}
                      </Link>
                    </td>
                    <td className="pr-3 text-right">{n("waiting")}</td>
                    <td className="pr-3 text-right">{n("skipped")}</td>
                    <td>
                      {!last ? (
                        <span className="text-mist/40">not in last run</span>
                      ) : last.error ? (
                        <span className="text-cinnabar" title={last.error}>
                          failed: {last.error.slice(0, 60)}
                        </span>
                      ) : (
                        <span className="text-jade/80">
                          ok · {last.seen} seen, {last.added} added,{" "}
                          {last.pending} review
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat
          label="New since last visit"
          value={
            <span className={newAddedCount ? "text-jade" : undefined}>
              {newAddedCount}
            </span>
          }
          note={`episodes added · ${newPending.length} new to review`}
        />
        <Stat
          label="Added"
          value={total("added")}
          note="Episodes now playing"
          href="/admin/servers"
        />
        <Stat
          label="Needs review"
          value={
            <span className={pending.length ? "text-gold" : undefined}>
              {pending.length}
            </span>
          }
        />
        <Stat
          label="Waiting"
          value={total("waiting")}
          note="Private, not embeddable or blocked: retried"
        />
        <Stat
          label="Skipped"
          value={total("skipped")}
          note="Trailers, previews, compilations"
        />
      </div>

      {newAdded.length > 0 && (
        <Panel
          title={`New episodes since your last visit (${newAddedCount})`}
        >
          <List
            items={newAdded.slice(0, 30)}
            note={(i) =>
              `${i.showTitle ?? `#${i.mediaId}`} · ep ${i.episode} · ${channel(i.channelId)}`
            }
          />
        </Panel>
      )}

      <div id="review" />
      <Panel
        title={`Needs review (${filtered.length}${filtered.length !== pending.length ? ` of ${pending.length}` : ""})`}
        desc="Check the video, fix the show or episode if needed, then approve. “Always use this show” teaches the importer that name, so later episodes skip the AniList search."
      >
        <div className="mb-3 flex flex-wrap gap-2 text-xs">
          {(Object.keys(VIEWS) as View[]).map((v) => (
            <Link
              key={v}
              href={href({ view: v, page: 1 })}
              className={`rounded-lg border px-2 py-1 ${v === view ? "border-jade/50 text-jade" : "border-white/10 text-mist/60 hover:text-white"}`}
            >
              {VIEWS[v]}
              {v !== "shows" &&
                ` (${
                  pending.filter(
                    (i) =>
                      (!chFilter || i.channelId === chFilter) &&
                      (v === "all" || kindOf(i) === v),
                  ).length
                })`}
            </Link>
          ))}
          <span className="mx-1 text-mist/30">|</span>
          <Link
            href={href({ channel: "", page: 1 })}
            className={
              !chFilter ? "text-jade" : "text-mist/60 hover:text-white"
            }
          >
            All channels
          </Link>
          {IMPORT_CHANNELS.map((c) => (
            <Link
              key={c.id}
              href={href({ channel: c.id, page: 1 })}
              className={
                chFilter === c.id
                  ? "text-jade"
                  : "text-mist/60 hover:text-white"
              }
            >
              {c.label}
            </Link>
          ))}
        </div>
        <div className="mb-3 space-y-2">
          <ApproveAllButton
            videoIds={filtered.filter((i) => i.mediaId && i.episode).map((i) => i.videoId)}
            noShow={filtered.filter((i) => !(i.mediaId && i.episode)).length}
          />
          <ApproveShownButton
            walked={view === "walk"}
            videoIds={shown
              .filter(
                (i) =>
                  (kindOf(i) === "would" ||
                    (view === "walk" && kindOf(i) === "walk")) &&
                  i.mediaId &&
                  i.episode,
              )
              .map((i) => i.videoId)}
          />
        </div>
        {view === "shows" && (
          <>
            <form action="/admin/import" className="mb-2 flex gap-2">
              <input type="hidden" name="view" value="shows" />
              {chFilter && <input type="hidden" name="channel" value={chFilter} />}
              <input
                name="q"
                defaultValue={q}
                placeholder="Find a show (Chinese or English name)"
                className="w-72 rounded-lg border border-white/10 bg-black/30 px-3 py-1.5 text-xs text-white outline-none placeholder:text-mist/35 focus:border-jade/60"
              />
              <button className="rounded-lg border border-white/15 px-3 py-1.5 text-xs text-white/85 hover:text-jade">
                Find
              </button>
              {q && (
                <Link href={`/admin/import?view=shows${chFilter ? `&channel=${chFilter}` : ""}#review`} className="self-center text-xs text-mist/60 hover:text-white">
                  clear
                </Link>
              )}
            </form>
            <p className="mb-3 text-xs text-mist/50">
              {allGroups.length} show groups
              {unnamed
                ? ` · ${unnamed} uploads without a show name (see “All”)`
                : ""}
              . Open a few videos first: approving a group adds up to 150
              servers per click, each still checked with YouTube.
            </p>
            {groups.length ? (
              <ul className="space-y-3">
                {groups.map((g) => (
                  <GroupCard
                    key={g.key}
                    autoOn={shiftKey(g.channelId, g.name) in settings.autoPublish}
                    g={g}
                    channelName={channel(g.channelId)}
                    kindOf={kindOf}
                    rawEp={rawEp}
                  />
                ))}
              </ul>
            ) : (
              <p className="text-sm text-mist/50">Nothing to review.</p>
            )}
          </>
        )}
        {view === "shows" ? null : shown.length ? (
          <ul className="space-y-3">
            {shown.map((i) => (
              <li
                key={i.videoId}
                className="rounded-xl border border-white/[0.06] bg-black/20 p-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <a
                      href={yt(i.videoId)}
                      target="_blank"
                      rel="noreferrer"
                      className="font-semibold text-white/90 hover:text-jade"
                    >
                      {i.title || i.videoId} ↗
                    </a>
                    <p className="mt-0.5 text-xs text-mist/50">
                      {channel(i.channelId)} · {relative(i.publishedAt)}
                      {i.mediaId && (
                        <>
                          {" "}
                          · guess:{" "}
                          <Link
                            href={`/admin/show/${i.mediaId}`}
                            className="text-jade hover:underline"
                          >
                            {i.showTitle ?? `#${i.mediaId}`}
                          </Link>
                        </>
                      )}
                    </p>
                    {i.reason && (
                      <p
                        className={`mt-1 text-xs ${kindOf(i) === "would" ? "text-jade/80" : "text-gold"}`}
                      >
                        {i.reason}
                      </p>
                    )}
                  </div>
                  <div className="flex gap-3 text-xs">
                    <form action={rejectImport}>
                      <input type="hidden" name="video" value={i.videoId} />
                      <button className="text-mist/60 hover:text-white">
                        Reject
                      </button>
                    </form>
                    {i.name && (
                      <form action={rejectImport}>
                        <input type="hidden" name="video" value={i.videoId} />
                        <input type="hidden" name="never" value="1" />
                        <button className="text-cinnabar hover:text-white">
                          Never import 《{i.name}》
                        </button>
                      </form>
                    )}
                  </div>
                </div>
                <div className="mt-2">
                  <ApproveImportForm
                    videoId={i.videoId}
                    show={i.mediaId}
                    episode={i.episode}
                    name={i.name}
                  />
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-mist/50">Nothing to review.</p>
        )}
        {pages > 1 && (
          <div className="mt-4 flex items-center gap-3 text-xs text-mist/60">
            {page > 1 && (
              <Link href={href({ page: page - 1 })} className="hover:text-jade">
                ← Previous
              </Link>
            )}
            <span>
              Page {page} of {pages}
            </span>
            {page < pages && (
              <Link href={href({ page: page + 1 })} className="hover:text-jade">
                Next →
              </Link>
            )}
          </div>
        )}
      </Panel>

      <Panel
        title="Fast publishing"
        desc="Upload alerts: YouTube tells Yunhai within minutes when an official channel uploads, and that channel's newest uploads are imported straight away (the daily run still catches anything missed). Automatic publishing: shows you turned it on for skip review on Tencent and iQIYI, as long as the episode number follows on from the last one on Yunhai."
      >
        <div className="grid gap-6 md:grid-cols-2">
          <div className="space-y-2 text-xs">
            <p className="font-semibold text-mist/60">Upload alerts</p>
            {!callbackUrl() && (
              <p className="text-gold">
                Alerts only work on the live site (YouTube can&apos;t reach
                this copy). Use the button there.
              </p>
            )}
            <ul className="space-y-1">
              {IMPORT_CHANNELS.map((c) => {
                const sub = subs[c.id];
                const live = sub && stillValid(sub.until);
                return (
                  <li key={c.id} className="text-mist/70">
                    {live ? (
                      <span className="text-jade">● </span>
                    ) : (
                      <span className="text-cinnabar">○ </span>
                    )}
                    {c.label}
                    <span className="text-mist/45">
                      {sub
                        ? ` · confirmed ${relative(sub.at)}, until ${new Date(sub.until).toLocaleDateString("en-GB")}`
                        : " · not subscribed yet"}
                    </span>
                  </li>
                );
              })}
            </ul>
            <p className="text-mist/50">
              {instant.lastAlertAt
                ? `Last alert ${relative(instant.lastAlertAt)}: ${instant.lastAlert ?? ""}`
                : "No alert received yet."}
              {instant.lastError && (
                <span className="block text-cinnabar">
                  Problem: {instant.lastError}
                </span>
              )}
            </p>
            <SubscribeAlertsButton />
          </div>
          <div className="space-y-2 text-xs">
            <p className="font-semibold text-mist/60">
              Publishing automatically (
              {Object.keys(settings.autoPublish).length})
            </p>
            {Object.keys(settings.autoPublish).length ? (
              <ul className="space-y-1">
                {Object.entries(settings.autoPublish).map(([k, media]) => {
                  const [chId] = k.split(":");
                  const sample = pending.find(
                    (i) =>
                      i.channelId === chId &&
                      i.name &&
                      shiftKey(chId, i.name) === k,
                  );
                  const shift = settings.episodeShift[k] ?? 0;
                  return (
                    <li key={k} className="flex flex-wrap items-center gap-2">
                      <span className="text-white/80">
                        《{sample?.name ?? k.slice(chId.length + 1)}》
                      </span>
                      <span className="text-mist/50">
                        {channel(chId)} →{" "}
                        <Link
                          href={`/admin/show/${media}`}
                          className="text-jade hover:underline"
                        >
                          {titleOf.get(media) ?? `#${media}`}
                        </Link>
                        {shift ? ` · shift ${shift > 0 ? "+" : ""}${shift}` : ""}
                      </span>
                      <form action={stopAutoPublish}>
                        <input type="hidden" name="key" value={k} />
                        <button className="text-mist/50 underline hover:text-white">
                          stop
                        </button>
                      </form>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-mist/50">
                None yet. Tick “Also publish this show&apos;s new episodes
                automatically” when approving a Tencent or iQIYI show in “By
                show”.
              </p>
            )}
          </div>
        </div>
      </Panel>

      <Panel
        title="Daily re-check of YouTube servers"
        desc="Every day after the import, each YouTube server is looked up again. Imported servers whose video was deleted, made private, had embedding turned off or is blocked everywhere can be switched off (never deleted); they come back on by themselves if the video returns. Servers you switched off yourself are never touched, and manually added servers are only reported."
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2 text-sm">
            <p className="text-mist/70">
              Daily cron:{" "}
              {settings.recheckApply ? (
                <Pill tone="jade">switches broken imported servers off</Pill>
              ) : (
                <Pill tone="gold">report only</Pill>
              )}
            </p>
            <form action={setRecheckApply}>
              <input
                type="hidden"
                name="on"
                value={settings.recheckApply ? "0" : "1"}
              />
              <button className="text-xs text-mist/60 underline hover:text-white">
                {settings.recheckApply
                  ? "Change to report only"
                  : "Let the daily cron switch broken servers off"}
              </button>
            </form>
            {lastRecheck ? (
              <p className="text-xs text-mist/50">
                Last re-check {relative(lastRecheck.at)} (
                {lastRecheck.applied ? "applied" : "report only"}):{" "}
                {lastRecheck.checked} servers, {lastRecheck.switchedOff.length}{" "}
                {lastRecheck.applied ? "switched off" : "would be switched off"}
                , {lastRecheck.restored.length}{" "}
                {lastRecheck.applied ? "back on" : "would come back"},{" "}
                {lastRecheck.regionChanged.length} region changes,{" "}
                {lastRecheck.manualProblems.length} manual servers look broken
                {lastRecheck.error && (
                  <span className="text-cinnabar"> · {lastRecheck.error}</span>
                )}
              </p>
            ) : (
              <p className="text-xs text-mist/50">No re-check yet.</p>
            )}
          </div>
          <RecheckButtons />
        </div>
        {lastRecheck && (
          <div className="mt-4 grid gap-4 text-xs md:grid-cols-2">
            <EpisodeList
              title={
                lastRecheck.applied ? "Switched off" : "Would be switched off"
              }
              rows={lastRecheck.switchedOff.map((r) => ({
                ...r,
                note: r.reason,
              }))}
              titleOf={titleOf}
            />
            <EpisodeList
              title="Manually added, looks broken (not changed)"
              rows={lastRecheck.manualProblems.map((r) => ({
                ...r,
                note: r.reason,
              }))}
              titleOf={titleOf}
            />
            <EpisodeList
              title={lastRecheck.applied ? "Back on" : "Would come back"}
              rows={lastRecheck.restored.map((r) => ({ ...r, note: "" }))}
              titleOf={titleOf}
            />
            <EpisodeList
              title="Country blocks changed"
              rows={lastRecheck.regionChanged}
              titleOf={titleOf}
            />
          </div>
        )}
        <p className="mt-4 text-xs text-mist/50">
          Off because of the re-check right now: {autoOff.length}
          {autoOff.length > 0 && (
            <>
              {" "}
              (e.g.{" "}
              {autoOff
                .slice(0, 5)
                .map(
                  (r) =>
                    `${titleOf.get(r.media_id) ?? `#${r.media_id}`} ep ${r.episode}: ${r.off_reason}`,
                )
                .join("; ")}
              )
            </>
          )}
        </p>
      </Panel>

      <Panel
        title={`Same episode from more than one channel (${duplicates.length})`}
        desc="Each copy stays as its own server. Without a default you picked, the channel listed first in the importer settings plays first; you can pick the default on the show's page."
      >
        {duplicates.length ? (
          <ul className="space-y-1.5 text-xs">
            {duplicates.slice(0, 40).map((rows) => (
              <li key={`${rows[0].media_id}:${rows[0].episode}`}>
                <Link
                  href={`/admin/show/${rows[0].media_id}`}
                  className="text-white/85 hover:text-jade"
                >
                  {titleOf.get(rows[0].media_id) ?? `#${rows[0].media_id}`} · ep{" "}
                  {rows[0].episode}
                </Link>
                <span className="text-mist/50">
                  {" "}
                  ·{" "}
                  {rows
                    .map(
                      (r) =>
                        `${r.label ?? "?"}${r.is_default ? " (default)" : ""}${r.is_active ? "" : " (off)"}`,
                    )
                    .join(" + ")}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-mist/50">None.</p>
        )}
      </Panel>

      <div className="grid gap-4 md:grid-cols-2">
        <div id="added">
          <Panel title={`Recently added (${total("added").toLocaleString("en-GB")})`}>
            <List
              items={added}
              note={(i) =>
                `${i.showTitle ?? `#${i.mediaId}`} · ep ${i.episode}${i.reason ? ` · ${i.reason}` : ""}`
              }
            />
            <Pager
              page={addedPage}
              pages={Math.max(1, Math.ceil(total("added") / LIST_PER_PAGE))}
              href={(n) => listHref("added", n)}
            />
          </Panel>
        </div>
        <Panel
          title="Waiting"
          desc="Retried on every run: private, members-only first, embedding off, premiere not started, or blocked everywhere."
        >
          <List items={waiting} note={(i) => i.reason ?? ""} />
          {total("waiting") > waiting.length && (
            <p className="mt-2 text-xs text-mist/45">
              Newest {waiting.length} of {total("waiting")}.
            </p>
          )}
        </Panel>
      </div>

      <Panel
        title="Import history"
        desc="The last 20 runs (daily cron and “Run import now”)."
      >
        {s.runs.length ? (
          <ul className="space-y-2 text-xs">
            {[...s.runs].reverse().map((r) => (
              <li key={r.at} className="border-t border-white/[0.06] pt-2">
                <span
                  className={r.errors.length ? "text-cinnabar" : "text-jade/80"}
                >
                  {r.errors.length ? "✗" : "✓"}
                </span>{" "}
                <span className="text-white/80">
                  {new Date(r.at).toLocaleString("en-GB", { timeZone: "UTC" })}{" "}
                  UTC
                </span>
                <span className="text-mist/50">
                  {" "}
                  · {r.mode} · {r.seen} looked at · {r.added} added ·{" "}
                  {r.pending} review · {r.waiting} waiting
                  {r.titlesCleared
                    ? ` · ${r.titlesCleared} old titles cleared`
                    : ""}
                  {r.recheck
                    ? ` · re-check: ${r.recheck.switchedOff.length} ${r.recheck.applied ? "off" : "would go off"}`
                    : ""}
                </span>
                {r.errors.map((e) => (
                  <p key={e} className="text-cinnabar/80">
                    {e}
                  </p>
                ))}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-mist/50">No runs yet.</p>
        )}
      </Panel>

      <details id="skipped" className="glass rounded-2xl p-5" open={skippedPage > 1}>
        <summary className="cursor-pointer font-display text-xl font-bold text-white">
          Skipped uploads ({total("skipped").toLocaleString("en-GB")})
        </summary>
        <div className="mt-4">
          <List items={skipped} note={(i) => i.reason ?? ""} />
          <Pager
            page={skippedPage}
            pages={Math.max(1, Math.ceil(total("skipped") / LIST_PER_PAGE))}
            href={(n) => listHref("skipped", n)}
          />
        </div>
      </details>
    </div>
  );
}

function GroupCard({
  autoOn,
  g,
  channelName,
  kindOf,
  rawEp,
}: {
  autoOn: boolean;
  g: { channelId: string; name: string; items: ImportItem[] };
  channelName: string;
  kindOf: (i: ImportItem) => string;
  rawEp: (i: ImportItem) => number | null;
}) {
  const ch = IMPORT_CHANNELS.find((c) => c.id === g.channelId);
  const raws = g.items.map(rawEp).filter((n): n is number => n != null);
  const rawMin = raws.length ? Math.min(...raws) : null;
  const rawMax = raws.length ? Math.max(...raws) : null;
  // guesses: which shows the importer thought of, most common first
  const guesses = new Map<number, { title: string; n: number }>();
  for (const i of g.items)
    if (i.mediaId) {
      const x = guesses.get(i.mediaId) ?? {
        title: i.showTitle ?? `#${i.mediaId}`,
        n: 0,
      };
      x.n++;
      guesses.set(i.mediaId, x);
    }
  const ranked = [...guesses.entries()].sort((a, b) => b[1].n - a[1].n);
  const top = ranked[0]?.[0];
  // suggested shift: what the top guess already implies, if every upload agrees
  const shifts = new Set(
    g.items
      .filter((i) => i.mediaId === top && i.episode != null && rawEp(i) != null)
      .map((i) => i.episode! - rawEp(i)!),
  );
  const shift = shifts.size === 1 ? [...shifts][0] : 0;
  const kinds = new Map<string, number>();
  for (const i of g.items)
    kinds.set(kindOf(i), (kinds.get(kindOf(i)) ?? 0) + 1);
  const KIND_LABEL: Record<string, string> = {
    would: "would add",
    walk: "numbered straight through",
    unmatched: "no AniList match",
    other: "other question",
  };
  // reasons grouped with the numbers ignored, but shown as a real example (numbers matter when checking)
  const reasons = new Map<string, { example: string; n: number }>();
  for (const i of g.items) {
    const k = (i.reason ?? "").replace(/\d+/g, "#");
    const x = reasons.get(k) ?? { example: i.reason ?? "", n: 0 };
    x.n++;
    reasons.set(k, x);
  }
  // same rule as approveGroup's "as guessed"
  const guessable = g.items.filter(
    (i) =>
      i.mediaId &&
      i.episode &&
      (kindOf(i) === "would" || kindOf(i) === "walk"),
  ).length;
  const sample = [...g.items].sort((a, b) => (rawEp(a) ?? 0) - (rawEp(b) ?? 0));
  const picks = [
    sample[0],
    sample[Math.floor(sample.length / 2)],
    sample.at(-1),
  ].filter((x, k, a): x is ImportItem => !!x && a.indexOf(x) === k);
  return (
    <li className="rounded-xl border border-white/[0.06] bg-black/20 p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-semibold text-white/90">
            《{g.name}》{" "}
            <span className="text-xs font-normal text-mist/50">
              · {channelName} · {g.items.length} upload
              {g.items.length === 1 ? "" : "s"}
              {rawMin != null &&
                ` · EP${rawMin}${rawMax !== rawMin ? `–${rawMax}` : ""}`}
            </span>
          </p>
          <p className="mt-0.5 text-xs text-mist/50">
            {[...kinds.entries()]
              .map(([k, n]) => `${n} ${KIND_LABEL[k] ?? k}`)
              .join(" · ")}
            {ranked.length > 0 && (
              <>
                {" · guess: "}
                {ranked.slice(0, 3).map(([id, x], k) => (
                  <span key={id}>
                    {k > 0 && ", "}
                    <Link
                      href={`/admin/show/${id}`}
                      className="text-jade hover:underline"
                    >
                      {x.title}
                    </Link>
                    {ranked.length > 1 && ` (${x.n})`}
                  </span>
                ))}
              </>
            )}
          </p>
          <ul className="mt-1 space-y-0.5 text-xs text-gold/80">
            {[...reasons.values()]
              .sort((a, b) => b.n - a.n)
              .slice(0, 3)
              .map((r) => (
                <li key={r.example} className="truncate" title={r.example}>
                  {r.n}× e.g. {r.example}
                </li>
              ))}
          </ul>
          <p className="mt-1 text-xs text-mist/50">
            Spot-check:{" "}
            {picks.map((i, k) => (
              <span key={i.videoId}>
                {k > 0 && " · "}
                <a
                  href={yt(i.videoId)}
                  target="_blank"
                  rel="noreferrer"
                  className="hover:text-jade"
                >
                  EP{rawEp(i) ?? "?"}
                  {i.episode != null &&
                    i.episode !== rawEp(i) &&
                    ` (→ ${i.episode})`}{" "}
                  ↗
                </a>
              </span>
            ))}
          </p>
        </div>
        <div className="flex gap-3 text-xs">
          <form action={rejectGroup}>
            <input type="hidden" name="channel" value={g.channelId} />
            <input type="hidden" name="name" value={g.name} />
            <button className="text-mist/60 hover:text-white">
              Reject all {g.items.length}
            </button>
          </form>
          <form action={rejectImport}>
            <input type="hidden" name="video" value={g.items[0].videoId} />
            <input type="hidden" name="never" value="1" />
            <button className="text-cinnabar hover:text-white">
              Never import 《{g.name}》
            </button>
          </form>
        </div>
      </div>
      <div className="mt-2">
        <GroupApproveForms
          channel={g.channelId}
          name={g.name}
          guessable={guessable}
          count={g.items.length}
          rawMin={rawMin}
          rawMax={rawMax}
          show={top}
          shift={shift}
          learnsShift={!!ch && ch.parser !== "default"}
          reviewOnly={!!ch?.reviewOnly}
          autoOn={autoOn}
        />
        {ranked.length === 0 && (
          <MakeLocalShowForm
            channel={g.channelId}
            name={g.name}
            suggested={guessEnglish(g.items.map((i) => i.title ?? ""), g.name) ?? ""}
          />
        )}
      </div>
    </li>
  );
}

function List({
  items,
  note,
}: {
  items: ImportItem[];
  note: (i: ImportItem) => string;
}) {
  if (!items.length) return <p className="text-sm text-mist/50">None yet.</p>;
  return (
    <ul className="space-y-2">
      {items.map((i) => (
        <li key={i.videoId} className="text-sm">
          <a
            href={yt(i.videoId)}
            target="_blank"
            rel="noreferrer"
            className="block truncate text-white/80 hover:text-jade"
          >
            {/* titles of settled uploads are cleared after 30 days (YouTube API data rules) */}
            {i.title || `Video ${i.videoId}`}
          </a>
          <span className="text-xs text-mist/45">{note(i)}</span>
        </li>
      ))}
    </ul>
  );
}

function EpisodeList({
  title,
  rows,
  titleOf,
}: {
  title: string;
  rows: { videoId: string; mediaId: number; episode: number; note: string }[];
  titleOf: Map<number, string>;
}) {
  return (
    <div>
      <p className="mb-1 font-semibold text-mist/60">
        {title} ({rows.length})
      </p>
      {rows.length ? (
        <ul className="space-y-1">
          {rows.slice(0, 20).map((r) => (
            <li key={r.videoId} className="text-mist/60">
              <Link
                href={`/admin/show/${r.mediaId}`}
                className="text-white/80 hover:text-jade"
              >
                {titleOf.get(r.mediaId) ?? `#${r.mediaId}`} ep {r.episode}
              </Link>{" "}
              <a
                href={yt(r.videoId)}
                target="_blank"
                rel="noreferrer"
                className="hover:text-jade"
              >
                ↗
              </a>
              {r.note && <span> · {r.note}</span>}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-mist/40">None.</p>
      )}
    </div>
  );
}
