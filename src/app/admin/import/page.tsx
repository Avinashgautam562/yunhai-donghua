import Link from "next/link";
import { Suspense } from "react";
import { requireAdmin } from "@/lib/auth";
import { allSources, relative } from "@/lib/admin-data";
import { IMPORT_CHANNELS } from "@/lib/importer/channels";
import { hasYoutubeKey } from "@/lib/importer";
import {
  readImports,
  readLastRecheck,
  readSettings,
  type ImportItem,
} from "@/lib/importer/state";
import { rejectImport, setRecheckApply } from "../actions";
import {
  ApproveImportForm,
  ApproveShownButton,
  MarkImportSeen,
  RecheckButtons,
  RunImportButton,
} from "../forms";
import { Panel, Pill, Stat } from "../ui";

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

const yt = (id: string) => `https://www.youtube.com/watch?v=${id}`;
const byNewest = (a: ImportItem, b: ImportItem) =>
  (b.publishedAt ?? "").localeCompare(a.publishedAt ?? "");
const PER_PAGE = 50;
const WOULD_ADD = "Review-only channel";
const WALKED = "Numbered straight through";
const VIEWS = {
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
  const [s, settings, lastRecheck, sources] = await Promise.all([
    readImports(),
    readSettings(),
    readLastRecheck(),
    allSources().catch(() => []),
  ]);
  const items = Object.values(s.items);
  const of = (st: ImportItem["status"]) =>
    items.filter((i) => i.status === st).sort(byNewest);
  const pending = of("pending");
  const waiting = of("waiting");
  const added = of("added");
  const skipped = of("skipped");
  const key = hasYoutubeKey();
  const lastRun = s.runs.at(-1);
  const channel = (id: string) =>
    IMPORT_CHANNELS.find((c) => c.id === id)?.name ?? id;
  const seenAt = settings.seenAt;
  const isNew = (i: ImportItem) => !seenAt || i.updatedAt > seenAt;
  const newAdded = added.filter(isNew);
  const newPending = pending.filter(isNew);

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
  const filtered = pending.filter(
    (i) =>
      (!chFilter || i.channelId === chFilter) &&
      (view === "all" || kindOf(i) === view),
  );
  const pages = Math.max(1, Math.ceil(filtered.length / PER_PAGE));
  const page = Math.min(pages, Math.max(1, Number(one(sp.page)) || 1));
  const shown = filtered.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  const href = (
    p: Partial<{ channel: string; view: string; page: number }>,
  ) => {
    const q = new URLSearchParams();
    const c = p.channel ?? chFilter;
    const v = p.view ?? view;
    if (c) q.set("channel", c);
    if (v !== "all") q.set("view", v);
    if ((p.page ?? 1) > 1) q.set("page", String(p.page));
    const qs = q.toString();
    return `/admin/import${qs ? `?${qs}` : ""}#review`;
  };

  // ── servers from two or more channels for the same episode ──
  const titleOf = new Map<number, string>();
  for (const i of items)
    if (i.mediaId && i.showTitle) titleOf.set(i.mediaId, i.showTitle);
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
                const mine = items.filter((i) => i.channelId === c.id);
                const n = (st: ImportItem["status"]) =>
                  mine.filter((i) => i.status === st).length;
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
            <span className={newAdded.length ? "text-jade" : undefined}>
              {newAdded.length}
            </span>
          }
          note={`episodes added · ${newPending.length} new to review`}
        />
        <Stat
          label="Added"
          value={added.length}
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
          value={waiting.length}
          note="Private, not embeddable or blocked: retried"
        />
        <Stat
          label="Skipped"
          value={skipped.length}
          note="Trailers, previews, compilations"
        />
      </div>

      {newAdded.length > 0 && (
        <Panel
          title={`New episodes since your last visit (${newAdded.length})`}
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
              {VIEWS[v]} (
              {
                pending.filter(
                  (i) =>
                    (!chFilter || i.channelId === chFilter) &&
                    (v === "all" || kindOf(i) === v),
                ).length
              }
              )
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
        <div className="mb-3">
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
        {shown.length ? (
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
        <Panel title="Recently added">
          <List
            items={added.slice(0, 40)}
            note={(i) =>
              `${i.showTitle ?? `#${i.mediaId}`} · ep ${i.episode}${i.reason ? ` · ${i.reason}` : ""}`
            }
          />
        </Panel>
        <Panel
          title="Waiting"
          desc="Retried on every run: private, members-only first, embedding off, premiere not started, or blocked everywhere."
        >
          <List items={waiting.slice(0, 40)} note={(i) => i.reason ?? ""} />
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

      <details className="glass rounded-2xl p-5">
        <summary className="cursor-pointer font-display text-xl font-bold text-white">
          Skipped uploads ({skipped.length})
        </summary>
        <div className="mt-4">
          <List items={skipped.slice(0, 100)} note={(i) => i.reason ?? ""} />
        </div>
      </details>
    </div>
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
