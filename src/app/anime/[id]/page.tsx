import type { Metadata } from "next";
import Image from "next/image";
import { seriesJsonLd, showMetadata } from "@/lib/seo";
import { JsonLd } from "@/components/JsonLd";
import { LiveIframe } from "@/components/LiveIframe";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { isLocalId, movedTarget } from "@/lib/local-shows";
import { Suspense } from "react";
import { getShowView } from "@/lib/views";
import { formatOf, plainText, score, statusOf, titleOf } from "@/lib/format";
import { PosterCard, SectionTitle } from "@/components/ui";
import { Countdown, LocalTime } from "@/components/time";
import { BookmarkSlot } from "@/components/account";
import { NotifyButton } from "@/components/NotifyButton";
import { RecordView } from "@/components/RecordView";
import { EpisodeGrid } from "@/components/EpisodeGrid";
import { accountsEnabled } from "@/lib/supabase/server";

export async function generateMetadata(
  props: PageProps<"/anime/[id]">,
): Promise<Metadata> {
  const { id } = await props.params;
  return showMetadata(Number(id));
}

export default function AnimePage(props: PageProps<"/anime/[id]">) {
  return (
    <Suspense fallback={<DetailSkeleton />}>
      <Detail params={props.params} />
    </Suspense>
  );
}

async function Detail({
  params,
}: {
  params: PageProps<"/anime/[id]">["params"];
}) {
  const { id } = await params;
  const num = Number(id);
  if (!Number.isInteger(num) || num <= 0) notFound();
  const view = await getShowView(num);
  if (!view) {
    // a Yunhai page that moved to AniList's page for the show
    const to = isLocalId(num) ? await movedTarget(num) : null;
    if (to) permanentRedirect(`/anime/${to}`);
    notFound();
  }
  const m = view.media;

  const cover = m.coverImage.extraLarge || m.coverImage.large;
  // Sidebar: aired episodes from the plan (1 to the latest, none skipped; AniList's schedule can miss some),
  // all of them for a short show, else the newest 12 with a link to the full list
  const airedList = view.plan.list.filter((e) => e.status !== "upcoming");
  const episodes = airedList.length <= 15 ? airedList : airedList.slice(0, 12);
  const videos = view.episodes;
  const plan = view.plan;
  const summary = [
    `${plan.aired} aired`,
    `${plan.available} on Yunhai`,
    plan.upcoming
      ? `${plan.upcoming} upcoming`
      : m.nextAiringEpisode
        ? "more upcoming"
        : null,
  ]
    .filter(Boolean)
    .join(" · ");
  // AniList's recommendations mix in Japanese anime: keep Chinese (and Taiwanese) animation only
  const recs = m.recommendations.nodes
    .map((n) => n.mediaRecommendation)
    .filter((r) => r !== null)
    .filter((r) => r.countryOfOrigin === "CN" || r.countryOfOrigin === "TW")
    .slice(0, 6);
  const facts: [string, string | number | null | undefined][] = [
    ["Format", formatOf(m.format)],
    ["Status", statusOf(m.status)],
    ["Episodes", m.episodes ?? "?"],
    ["Aired", plan.aired],
    ["On Yunhai", plan.aired ? `${plan.available} / ${plan.aired}` : null],
    ["Duration", m.duration ? `${m.duration} min` : null],
    [
      "Season",
      m.season && m.seasonYear
        ? `${m.season.toLowerCase()} ${m.seasonYear}`
        : m.seasonYear,
    ],
    ["Studio", m.studios.nodes.map((s) => s.name).join(", ")],
    ["Source", m.source?.replace(/_/g, " ").toLowerCase()],
    ["Listed by", isLocalId(m.id) ? "Yunhai (not on AniList yet)" : null],
  ];

  return (
    <main>
      <JsonLd data={seriesJsonLd(m)} />
      {/* banner */}
      <div className="relative -mt-[76px] h-[380px] overflow-hidden">
        {(m.bannerImage || cover) && (
          <Image
            src={m.bannerImage || cover!}
            alt=""
            fill
            priority
            sizes="100vw"
            className={`object-cover ${m.bannerImage ? "" : "scale-110 blur-2xl"}`}
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-ink via-ink/60 to-ink/20" />
        {m.title.native && (
          <p className="vertical absolute right-8 top-24 hidden font-brush text-5xl text-white/70 md:block">
            {m.title.native}
          </p>
        )}
      </div>

      <div className="relative mx-auto -mt-56 max-w-[1320px] px-3 sm:px-6">
        <div className="grid gap-8 md:grid-cols-[240px_1fr]">
          <div className="mx-auto w-[200px] md:w-full">
            <div className="cut-corner relative aspect-[2/3] overflow-hidden shadow-2xl">
              {cover && (
                <Image
                  src={cover}
                  alt={titleOf(m)}
                  fill
                  priority
                  sizes="240px"
                  className="object-cover"
                />
              )}
            </div>
            {videos.length ? (
              <Link
                href={`/anime/${m.id}/watch/${videos[0].episode}`}
                className="cut-corner-sm mt-4 block bg-jade py-3 text-center text-sm font-bold text-ink transition hover:bg-white"
              >
                ▶ Watch Ep {videos[0].episode}
              </Link>
            ) : (
              <p className="cut-corner-sm mt-4 border border-white/10 bg-white/[0.04] py-3 text-center text-sm font-semibold text-mist/60">
                {plan.aired > 0 ? "Not available on Yunhai yet" : "Coming soon"}
              </p>
            )}
            <div className="mt-2">
              <Suspense fallback={null}>
                <BookmarkSlot
                  mediaId={m.id}
                  title={titleOf(m)}
                  cover={m.coverImage.large}
                />
              </Suspense>
            </div>
            {(m.status === "RELEASING" || m.status === "NOT_YET_RELEASED" || m.status === "HIATUS") && (
              <div className="mt-2">
                <NotifyButton mediaId={m.id} />
              </div>
            )}
            <RecordView
              accounts={accountsEnabled}
              mediaId={m.id}
              title={titleOf(m)}
              cover={m.coverImage.large}
            />
          </div>

          <div className="rise pt-2 md:pt-24">
            <div className="flex flex-wrap gap-2 text-[11px] font-semibold uppercase tracking-wider">
              <span className="cut-corner-sm bg-cinnabar px-2 py-1 text-white">
                {statusOf(m.status)}
              </span>
              {m.averageScore && (
                <span className="rounded-md bg-gold/15 px-2 py-1 text-gold">
                  ★ {score(m.averageScore)}
                </span>
              )}
              {m.genres.map((g) => (
                <Link
                  key={g}
                  href={`/search?genre=${encodeURIComponent(g)}`}
                  className="rounded-md border border-white/15 bg-black/30 px-2 py-1 text-mist/80 backdrop-blur hover:text-jade"
                >
                  {g}
                </Link>
              ))}
            </div>
            <h1 className="mt-3 font-display text-4xl font-bold leading-tight text-white sm:text-5xl">
              {titleOf(m)}
            </h1>
            {m.title.romaji && m.title.romaji !== titleOf(m) && (
              <p className="mt-1 text-mist/60">{m.title.romaji}</p>
            )}
            {m.nextAiringEpisode && (
              <p className="mt-3 inline-flex rounded-lg border border-gold/30 bg-gold/10 px-3 py-1.5 text-sm text-gold">
                <Countdown
                  at={m.nextAiringEpisode.airingAt}
                  episode={m.nextAiringEpisode.episode}
                />
              </p>
            )}

            <div className="glass mt-6 rounded-2xl p-5">
              <div className="space-y-3 text-[15px] leading-relaxed text-mist/85">
                {plainText(m.description).map((p, i) => (
                  <p key={i}>{p}</p>
                ))}
              </div>
              <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-3 border-t border-white/10 pt-4 text-sm sm:grid-cols-4">
                {facts
                  .filter(([, v]) => v)
                  .map(([k, v]) => (
                    <div key={k}>
                      <dt className="text-[11px] uppercase tracking-wider text-mist/45">
                        {k}
                      </dt>
                      <dd className="font-semibold capitalize text-white/90">
                        {v}
                      </dd>
                    </div>
                  ))}
              </dl>
            </div>
          </div>
        </div>

        <div className="mt-14 grid gap-10 lg:grid-cols-[1fr_340px]">
          <div className="min-w-0 space-y-14">
            <section>
              <SectionTitle
                id="episodes"
                glyph="播"
                title="Episodes"
                sub={summary}
              />
              <div className="space-y-4">
                {videos.length > 0 && (
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    {videos.map((v) => (
                      <Link
                        key={v.episode}
                        href={`/anime/${m.id}/watch/${v.episode}`}
                        className="group glass overflow-hidden rounded-xl"
                      >
                        <div className="relative aspect-video">
                          {(v.thumbnail ?? m.bannerImage ?? cover) && (
                            <Image
                              src={(v.thumbnail ?? m.bannerImage ?? cover)!}
                              alt={`${titleOf(m)} episode ${v.episode}`}
                              fill
                              sizes="(min-width:768px) 260px, 45vw"
                              // thumbnails come from several video hosts, so they're shown as-is
                              unoptimized={Boolean(v.thumbnail)}
                              className="object-cover transition duration-500 group-hover:scale-105"
                            />
                          )}
                          <div className="absolute inset-0 bg-gradient-to-t from-black/70 to-transparent" />
                          <span className="cut-corner-sm absolute bottom-2 left-2 bg-cinnabar px-2 py-0.5 text-[11px] font-bold text-white">
                            Ep {v.episode}
                          </span>
                          <span className="absolute inset-0 grid place-items-center opacity-0 transition group-hover:opacity-100">
                            <span className="grid h-11 w-11 place-items-center rounded-full bg-jade/90 text-ink">
                              ▶
                            </span>
                          </span>
                        </div>
                        {v.servers > 1 && (
                          <p className="truncate px-2.5 py-2 text-[11px] text-mist/55">
                            {v.servers} servers
                          </p>
                        )}
                      </Link>
                    ))}
                  </div>
                )}
                {videos.length === 0 && (
                  <div className="glass rounded-2xl p-5 text-sm text-mist/60">
                    {plan.aired > 0
                      ? `None of the ${plan.aired} aired ${plan.aired === 1 ? "episode is" : "episodes are"} on Yunhai yet. Episodes appear here as soon as an official video is added.`
                      : "This show hasn't aired yet. Episodes appear here once they air and an official video is added."}
                  </div>
                )}
                {plan.list.length > 0 && (
                  <EpisodeGrid mediaId={m.id} plan={plan} />
                )}
              </div>
            </section>

            {m.trailer?.site === "youtube" && (
              <section>
                <SectionTitle glyph="映" title="Trailer" />
                <div className="glass overflow-hidden rounded-2xl p-2">
                  <LiveIframe
                    className="aspect-video w-full overflow-hidden rounded-xl"
                    src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(m.trailer.id)}`}
                    title={`${titleOf(m)} trailer`}
                    loading="lazy"
                    allow="accelerometer; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                  />
                </div>
              </section>
            )}

            {m.characters.edges.length > 0 && (
              <section>
                <SectionTitle glyph="人" title="Characters" />
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {m.characters.edges.map((c) => (
                    <div
                      key={c.node.id}
                      className="glass flex items-center gap-3 rounded-xl p-2"
                    >
                      <div className="relative h-14 w-11 shrink-0 overflow-hidden rounded-lg">
                        {c.node.image.large && (
                          <Image
                            src={c.node.image.large}
                            alt={c.node.name.full}
                            fill
                            sizes="44px"
                            className="object-cover"
                          />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-[13px] font-semibold text-white/90">
                          {c.node.name.full}
                        </p>
                        {c.node.name.native && (
                          <p className="truncate font-brush text-sm text-gold/80">
                            {c.node.name.native}
                          </p>
                        )}
                        <p className="text-[10px] uppercase tracking-wider text-mist/45">
                          {c.role.toLowerCase()}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>

          <aside className="space-y-10">
            {episodes.length > 0 && (
              <section>
                <SectionTitle
                  glyph="集"
                  title={plan.aired > episodes.length ? "Latest Episodes" : "Episodes"}
                />
                <ul className="glass divide-y divide-white/[0.06] rounded-2xl px-4 py-1">
                  {episodes.map((e) => (
                    <li
                      key={e.episode}
                      className="flex items-center justify-between py-2.5 text-sm"
                    >
                      {e.status === "available" ? (
                        <Link
                          href={`/anime/${m.id}/watch/${e.episode}`}
                          className="font-semibold text-jade hover:text-white"
                        >
                          ▶ Episode {e.episode}
                        </Link>
                      ) : (
                        <span className="font-semibold text-white/90">
                          Episode {e.episode}
                          <span className="ml-2 text-[10px] font-semibold uppercase tracking-wider text-mist/40">
                            Not on Yunhai yet
                          </span>
                        </span>
                      )}
                      <span className="text-xs text-mist/50">
                        {e.airingAt && <LocalTime at={e.airingAt} withDay />}
                      </span>
                    </li>
                  ))}
                </ul>
                {plan.aired > episodes.length && (
                  <a
                    href="#episodes"
                    className="mt-2 block text-right text-xs font-semibold text-jade hover:text-white"
                  >
                    All {plan.aired} episodes ↑
                  </a>
                )}
              </section>
            )}
          </aside>
        </div>

        {recs.length > 0 && (
          <section className="mt-14">
            <SectionTitle glyph="荐" title="You may also like" />
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-6">
              {recs.map((r) => (
                <PosterCard key={r.id} media={r} caption={statusOf(r.status)} />
              ))}
            </div>
          </section>
        )}
      </div>
    </main>
  );
}

function DetailSkeleton() {
  return (
    <main className="mx-auto max-w-[1320px] px-3 pt-10 sm:px-6">
      <div className="grid gap-8 md:grid-cols-[240px_1fr]">
        <div className="cut-corner aspect-[2/3] animate-pulse bg-white/[0.05]" />
        <div className="space-y-4 pt-24">
          <div className="h-10 w-2/3 animate-pulse rounded-lg bg-white/[0.05]" />
          <div className="h-40 animate-pulse rounded-2xl bg-white/[0.04]" />
        </div>
      </div>
    </main>
  );
}
