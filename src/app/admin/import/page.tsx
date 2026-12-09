import Link from "next/link";
import { Suspense } from "react";
import { requireAdmin } from "@/lib/auth";
import { relative } from "@/lib/admin-data";
import { IMPORT_CHANNELS } from "@/lib/importer/channels";
import { hasYoutubeKey } from "@/lib/importer";
import { readImports, type ImportItem } from "@/lib/importer/state";
import { rejectImport } from "../actions";
import { ApproveImportForm, RunImportButton } from "../forms";
import { Panel, Pill, Stat } from "../ui";

export const metadata = { title: "Import · Admin", robots: { index: false } };

export default function ImportPage() {
  return (
    <main className="mx-auto mt-8 max-w-[1100px] px-3 sm:px-6">
      <Suspense fallback={<p className="text-mist/50">Loading…</p>}>
        <Importer />
      </Suspense>
    </main>
  );
}

const yt = (id: string) => `https://www.youtube.com/watch?v=${id}`;
const byNewest = (a: ImportItem, b: ImportItem) =>
  (b.publishedAt ?? "").localeCompare(a.publishedAt ?? "");

async function Importer() {
  await requireAdmin();
  const s = await readImports();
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

  return (
    <div className="space-y-6">
      <Panel
        title="Import from official YouTube channels"
        desc="Full episodes posted by the platforms that own the shows become episode servers automatically. Trailers, highlights and Shorts are skipped. Anything uncertain waits below for you."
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
            <ul className="space-y-1 text-mist/60">
              {IMPORT_CHANNELS.map((c) => (
                <li key={c.id}>
                  <a
                    href={`https://www.youtube.com/${c.handle}`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-white/85 hover:text-jade"
                  >
                    {c.name} ↗
                  </a>{" "}
                  <span className="text-xs">
                    · server name “{c.label}”
                    {s.fullyImported.includes(c.id)
                      ? " · back catalogue imported"
                      : ""}
                  </span>
                </li>
              ))}
            </ul>
            <p className="text-xs text-mist/45">
              {lastRun
                ? `Last run ${relative(lastRun.at)}: ${lastRun.seen} new uploads, ${lastRun.added} added.`
                : "Never run yet."}
            </p>
          </div>
          <RunImportButton />
        </div>
      </Panel>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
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
          note="Members-only or not embeddable yet"
        />
        <Stat
          label="Skipped"
          value={skipped.length}
          note="Trailers, clips, Shorts"
        />
      </div>

      <Panel
        title="Needs review"
        desc="Check the video, fix the show or episode if needed, then approve. “Always use this show” teaches the importer that name, so later episodes go straight in."
      >
        {pending.length ? (
          <ul className="space-y-3">
            {pending.map((i) => (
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
                      {i.title} ↗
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
                      <p className="mt-1 text-xs text-gold">{i.reason}</p>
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
          desc="Retried on every run; channels often make episodes public a week after members get them."
        >
          <List items={waiting.slice(0, 40)} note={(i) => i.reason ?? ""} />
        </Panel>
      </div>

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
            {i.title}
          </a>
          <span className="text-xs text-mist/45">{note(i)}</span>
        </li>
      ))}
    </ul>
  );
}
