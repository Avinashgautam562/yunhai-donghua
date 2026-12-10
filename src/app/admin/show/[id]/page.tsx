import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getMedia } from "@/lib/anilist";
import { requireAdmin } from "@/lib/auth";
import {
  displayEpisode,
  expandSchedule,
  getStore,
  nowSeconds,
} from "@/lib/store";
import { titleOf } from "@/lib/format";
import {
  clearSchedule,
  deleteSource,
  setTracked,
  makeDefaultSource,
  toggleSource,
} from "../../actions";
import { isLocalId, readLocalShows } from "@/lib/local-shows";
import {
  AddSourceForm,
  EditSourceForm,
  LocalShowEditor,
  OffsetForm,
  ScheduleForm,
} from "../../forms";
import {
  getAdminSources,
  sourcesAdminEnabled,
  type SourceRow,
} from "@/lib/sources";
import { allowedMediaHosts } from "@/lib/providers";
import { PROVIDER_META } from "@/lib/providers/meta";

export const metadata = { title: "Edit show", robots: { index: false } };

export default function EditShowPage(props: PageProps<"/admin/show/[id]">) {
  return (
    <main className="mx-auto mt-10 max-w-[1000px] px-3 sm:px-6">
      <Suspense fallback={<p className="text-mist/50">Loading…</p>}>
        <Editor params={props.params} searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}

/** Unix seconds → "YYYY-MM-DDTHH:mm" in China time, for datetime-local inputs. */
const toBeijingInput = (at: number) =>
  new Date((at + 8 * 3600) * 1000).toISOString().slice(0, 16);
const beijingLabel = (at: number) =>
  new Date(at * 1000).toLocaleString("en-GB", {
    timeZone: "Asia/Shanghai",
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }) + " (China)";

function Card({
  id,
  title,
  desc,
  children,
}: {
  id?: string;
  title: string;
  desc: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="glass scroll-mt-24 rounded-2xl p-5">
      <h2 className="font-display text-2xl font-bold text-white">{title}</h2>
      <p className="mb-5 mt-1 text-sm text-mist/55">{desc}</p>
      {children}
    </section>
  );
}

async function Editor({
  params,
  searchParams,
}: {
  params: PageProps<"/admin/show/[id]">["params"];
  searchParams: PageProps<"/admin/show/[id]">["searchParams"];
}) {
  await requireAdmin();
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const [m, store, sources] = await Promise.all([
    getMedia(id),
    getStore(),
    getAdminSources(id),
  ]);
  if (!m) notFound();
  const local = isLocalId(id) ? (await readLocalShows()).find((s) => s.id === id) : undefined;

  const now = nowSeconds();
  const settings = store.shows[id] ?? {};
  const offset = settings.offset ?? 0;
  const manual = settings.schedule;
  const upcoming = manual
    ? expandSchedule(manual, now, now + 60 * 86400).slice(0, 3)
    : [];
  const lastAniList = m.recentEpisodes[0];

  const scheduleDefaults = manual
    ? {
        episode: upcoming[0]?.episode,
        airsAt: upcoming[0] && toBeijingInput(upcoming[0].airingAt),
        interval: manual.intervalDays,
      }
    : {
        episode: lastAniList
          ? displayEpisode(store, id, lastAniList.episode) + 1
          : undefined,
      };

  const latestVideo = sources[0]?.episode; // sorted newest episode first
  const askedEp = Number((await searchParams).ep); // from the Coverage page's "Add ep N"
  const suggestedEpisode =
    Number.isInteger(askedEp) && askedEp > 0
      ? askedEp
      : latestVideo
        ? latestVideo + 1
        : lastAniList
          ? displayEpisode(store, id, lastAniList.episode)
          : undefined;

  return (
    <div className="space-y-8">
      <Link
        href="/admin"
        className="text-xs font-semibold uppercase tracking-wider text-jade hover:text-white"
      >
        ← Admin
      </Link>
      <div className="flex items-center gap-4">
        <div className="cut-corner-sm relative h-[96px] w-[68px] shrink-0 overflow-hidden">
          {m.coverImage.large && (
            <Image
              src={m.coverImage.large}
              alt=""
              fill
              sizes="68px"
              className="object-cover"
            />
          )}
        </div>
        <div>
          <h1 className="font-display text-3xl font-bold text-white">
            {titleOf(m)}
          </h1>
          <p className="text-sm text-mist/55">
            {m.title.native} · {local ? "Yunhai page" : "AniList"} #{id} ·{" "}
            <Link href={`/anime/${id}`} className="text-jade hover:underline">
              View public page
            </Link>
          </p>
        </div>
        <form action={setTracked} className="ml-auto">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="on" value={settings.tracked ? "0" : "1"} />
          <button
            title="Tracked shows stay on the Coverage page even without servers, whatever AniList says about them."
            className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
              settings.tracked
                ? "border border-jade/40 bg-jade/10 text-jade hover:bg-transparent"
                : "border border-white/15 text-mist/70 hover:border-jade/50 hover:text-white"
            }`}
          >
            {settings.tracked
              ? "✓ Tracking on Coverage"
              : "+ Track on Coverage"}
          </button>
        </form>
      </div>

      {local && (
        <Card
          title="Yunhai page"
          desc="This show isn't on AniList, so Yunhai keeps its details. Edit them here, or move the episodes to AniList once AniList lists it."
        >
          <LocalShowEditor show={local} />
        </Card>
      )}
      <Card
        title="Air schedule"
        desc={
          <>
            AniList says:{" "}
            {m.nextAiringEpisode
              ? `episode ${m.nextAiringEpisode.episode} on ${beijingLabel(m.nextAiringEpisode.airingAt)}.`
              : "no upcoming episode."}{" "}
            A schedule you set here replaces AniList&apos;s for this show
            everywhere on the site.
          </>
        }
      >
        {manual && (
          <div className="mb-5 flex flex-wrap items-center gap-3 rounded-xl border border-gold/25 bg-gold/[0.06] p-3 text-sm">
            <span className="font-semibold text-gold">
              Your schedule is active.
            </span>
            <span className="text-mist/70">
              Next:{" "}
              {upcoming
                .map((u) => `Ep ${u.episode} · ${beijingLabel(u.airingAt)}`)
                .join("  /  ")}
            </span>
            <form action={clearSchedule} className="ml-auto">
              <input type="hidden" name="id" value={id} />
              <button className="text-xs text-cinnabar hover:underline">
                Remove, use AniList
              </button>
            </form>
          </div>
        )}
        <ScheduleForm id={id} defaults={scheduleDefaults} />
      </Card>

      <Card
        title="Episode numbering"
        desc={
          <>
            If AniList counts per season (e.g. Ep 1) but fans count the whole
            series (e.g. Ep 157), add the difference here. AniList&apos;s latest
            aired episode is{" "}
            <b className="text-white">
              {lastAniList ? lastAniList.episode : "unknown"}
            </b>
            {offset ? (
              <>
                , shown on the site as{" "}
                <b className="text-white">
                  {lastAniList ? lastAniList.episode + offset : "—"}
                </b>
              </>
            ) : null}
            .
          </>
        }
      >
        <OffsetForm id={id} offset={offset} />
      </Card>

      <Card
        id="servers"
        title="Episode servers"
        desc={
          <>
            Add every place an episode can be played: YouTube, Dailymotion,
            Rumble, OK.ru or your own HLS/MP4 files. Viewers switch between them
            on the episode page. Each video is checked with its provider before
            it&apos;s saved, and the uploader is shown, so make sure it&apos;s
            the rights holder&apos;s own channel or a source you&apos;re
            licensed to use.
          </>
        }
      >
        {sourcesAdminEnabled ? (
          <>
            <AddSourceForm
              id={id}
              suggestedEpisode={suggestedEpisode}
              selfHosted={allowedMediaHosts()}
            />
            <SourceList id={id} sources={sources} />
          </>
        ) : (
          <p className="rounded-xl border border-gold/25 bg-gold/[0.06] p-4 text-sm text-gold">
            Video servers are stored in Supabase. Add{" "}
            <code>SUPABASE_SECRET_KEY</code> to <code>.env.local</code> (server
            only) and restart the site to manage them here.
          </p>
        )}
      </Card>
    </div>
  );
}

function SourceList({ id, sources }: { id: number; sources: SourceRow[] }) {
  if (!sources.length)
    return <p className="mt-6 text-sm text-mist/45">No servers yet.</p>;
  const byEpisode = new Map<number, SourceRow[]>();
  for (const src of sources)
    byEpisode.set(src.episode, [...(byEpisode.get(src.episode) ?? []), src]);
  return (
    <div className="mt-8 space-y-6">
      {[...byEpisode.entries()].map(([episode, list]) => (
        <div key={episode} className="rounded-xl border border-white/[0.07]">
          <div className="flex items-center justify-between border-b border-white/[0.07] px-3 py-2">
            <h3 className="text-sm font-bold text-white">Episode {episode}</h3>
            <Link
              href={`/anime/${id}/watch/${episode}`}
              className="text-xs text-jade hover:underline"
            >
              Open episode page →
            </Link>
          </div>
          <ul className="divide-y divide-white/[0.06]">
            {list.map((src) => (
              <li
                key={src.id}
                className={`space-y-2 p-3 ${src.is_active ? "" : "opacity-60"}`}
              >
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="rounded-md bg-white/10 px-2 py-0.5 text-xs font-bold text-white">
                    {PROVIDER_META[src.provider].name}
                  </span>
                  {src.is_default && (
                    <span className="rounded-md bg-jade/20 px-2 py-0.5 text-xs font-bold text-jade">
                      Default
                    </span>
                  )}
                  {!src.is_active && (
                    <span className="rounded-md bg-cinnabar/20 px-2 py-0.5 text-xs font-bold text-cinnabar">
                      Off
                    </span>
                  )}
                  <span className="min-w-0 flex-1 truncate text-xs text-mist/55">
                    {src.title ?? src.video_id}
                    {src.uploader && (
                      <>
                        {" "}
                        · uploaded by{" "}
                        <span className="text-gold/90">{src.uploader}</span>
                      </>
                    )}
                    {!src.uploader &&
                      (src.provider === "okru"
                        ? " · uploader not verifiable, check on ok.ru"
                        : "")}
                  </span>
                  <a
                    href={src.uploader_url ?? src.embed_url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs text-jade hover:underline"
                  >
                    Check ↗
                  </a>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <EditSourceForm source={src} />
                  <div className="ml-auto flex items-center gap-1">
                    {!src.is_default && (
                      <form action={makeDefaultSource}>
                        <input type="hidden" name="id" value={id} />
                        <input type="hidden" name="episode" value={episode} />
                        <input type="hidden" name="source" value={src.id} />
                        <button className="rounded-lg px-2 py-1 text-xs text-jade hover:bg-jade/10">
                          Make default
                        </button>
                      </form>
                    )}
                    <form action={toggleSource}>
                      <input type="hidden" name="source" value={src.id} />
                      <input
                        type="hidden"
                        name="on"
                        value={src.is_active ? "0" : "1"}
                      />
                      <button className="rounded-lg px-2 py-1 text-xs text-mist/70 hover:bg-white/10">
                        {src.is_active ? "Switch off" : "Switch on"}
                      </button>
                    </form>
                    <form action={deleteSource}>
                      <input type="hidden" name="source" value={src.id} />
                      <button className="rounded-lg px-2 py-1 text-xs text-cinnabar hover:bg-cinnabar/10">
                        Remove
                      </button>
                    </form>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
