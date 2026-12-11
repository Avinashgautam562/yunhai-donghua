import Image from "next/image";
import Link from "next/link";
import { GENRES } from "@/lib/anilist";
import { getHomeView } from "@/lib/views";
import { statusOf, titleOf } from "@/lib/format";
import { Hero } from "@/components/Hero";
import { WeeklySchedule } from "@/components/WeeklySchedule";
import { Rankings } from "@/components/Rankings";
import { PosterCard, SectionTitle } from "@/components/ui";
import { LocalDate, TimeAgo } from "@/components/time";
import { ContinueWatching } from "@/components/ContinueWatching";
import { Suspense } from "react";
import { pageMeta } from "@/lib/site";
import { showHref, watchHref } from "@/lib/links";
import { pagePaths } from "@/lib/model/paths";

export const metadata = pageMeta({
  description:
    "Donghua (Chinese anime) airing schedules, show guides and official free episodes from the studios' own YouTube channels.",
  path: "/",
});

export default async function Home() {
  const data = await getHomeView();
  const paths = await pagePaths([
    ...data.hero.map((m) => m.id),
    ...data.newOnYunhai.map((a) => a.media.id),
    ...data.coming.map((a) => a.media.id),
    ...data.schedule.map((it) => it.media.id),
    ...[...data.trending, ...data.topRated, ...data.allTime, ...data.fresh].map((m) => m.id),
  ]);

  return (
    <main>
      <Hero slides={data.hero} paths={paths} />

      <div className="mx-auto mt-12 grid max-w-[1320px] gap-10 px-3 sm:px-6 lg:grid-cols-[1fr_340px]">
        <div className="min-w-0 space-y-14">
          <Suspense fallback={null}>
            <ContinueWatching />
          </Suspense>
          {data.newOnYunhai.length > 0 && (
            <section>
              <SectionTitle
                id="new"
                glyph="新"
                title="New on Yunhai"
                sub="Episodes just added from official channels"
                action={
                  <Link
                    href="/search?playable=1"
                    className="shrink-0 text-xs font-semibold uppercase tracking-wider text-jade hover:text-white"
                  >
                    All on Yunhai →
                  </Link>
                }
              />
              <div className="grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-3 md:grid-cols-4">
                {data.newOnYunhai.map((a, i) => (
                  <PosterCard
                    key={a.media.id}
                    media={a.media}
                    priority={i < 4}
                    badge={`▶ Ep ${a.episode}`}
                    href={watchHref(a.media.id, a.episode, paths)}
                    caption={
                      <>
                        <span className="font-semibold text-jade">Added</span>{" "}
                        <TimeAgo at={a.addedAt} />
                      </>
                    }
                  />
                ))}
              </div>
            </section>
          )}

          {data.coming.length > 0 && (
            <section>
              <SectionTitle
                id="coming"
                glyph="候"
                title="Aired in China · Coming to Yunhai"
                sub="Newest episodes that aired but aren't on Yunhai yet"
              />
              <div className="grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-3 md:grid-cols-4">
                {data.coming.map((a) => (
                  <PosterCard
                    key={a.media.id}
                    media={a.media}
                    href={showHref(a.media.id, paths)}
                    badge={`Ep ${a.episode}`}
                    badgeMuted
                    caption={
                      <>
                        <span>
                          Aired <TimeAgo at={a.airingAt} />
                        </span>
                        <span className="block font-semibold text-mist/50">
                          {a.expectedAt ? (
                            <>
                              Expected on Yunhai{" "}
                              <span className="text-gold/90">
                                <LocalDate at={a.expectedAt} />
                              </span>
                            </>
                          ) : a.onYunhai ? (
                            "Date not known yet"
                          ) : (
                            "No official free upload yet"
                          )}
                        </span>
                      </>
                    }
                  />
                ))}
              </div>
            </section>
          )}

          <section>
            <SectionTitle
              id="schedule"
              glyph="期"
              title="Weekly Schedule"
              sub="Upcoming and aired this week"
            />
            <WeeklySchedule items={data.schedule} paths={paths} />
          </section>

          <section>
            <SectionTitle
              glyph="热"
              title="Trending Now"
              sub="Trending on AniList · ▶ plays on Yunhai"
            />
            <div className="scrollbar-none -mx-3 flex snap-x gap-4 overflow-x-auto px-3 pb-2">
              {data.trending.map((m) => (
                <div
                  key={m.id}
                  className="w-[150px] shrink-0 snap-start sm:w-[170px]"
                >
                  <PosterCard
                    media={m}
                    href={showHref(m.id, paths)}
                    caption={
                      data.onYunhai.includes(m.id) ? (
                        <>
                          <span className="font-semibold text-jade">▶ On Yunhai</span> ·{" "}
                          {statusOf(m.status)}
                        </>
                      ) : (
                        statusOf(m.status)
                      )
                    }
                  />
                </div>
              ))}
            </div>
          </section>
        </div>

        <aside className="space-y-10">
          <section>
            <SectionTitle
              id="rankings"
              glyph="榜"
              title="Rankings"
              sub="From AniList · ▶ plays on Yunhai"
            />
            <Rankings
              onYunhai={data.onYunhai}
              paths={paths}
              tabs={[
                { label: "Trending", items: data.trending },
                { label: "Top rated", items: data.topRated },
                { label: "All time", items: data.allTime },
              ]}
            />
          </section>

          <section>
            <SectionTitle glyph="初" title="New Series" />
            <div className="glass space-y-1 rounded-2xl p-3">
              {data.fresh.map((m) => (
                <Link
                  key={m.id}
                  href={showHref(m.id, paths)}
                  className="group flex gap-3 rounded-xl p-1.5 transition hover:bg-white/[0.05]"
                >
                  <div className="cut-corner-sm relative h-[64px] w-[46px] shrink-0 overflow-hidden">
                    {m.coverImage.large && (
                      <Image
                        src={m.coverImage.large}
                        alt={`${titleOf(m)} poster`}
                        fill
                        sizes="46px"
                        className="object-cover"
                      />
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="line-clamp-2 text-[13px] font-semibold text-white/90 group-hover:text-jade">
                      {titleOf(m)}
                    </p>
                    <p className="text-[11px] text-mist/50">
                      {m.genres.slice(0, 3).join(" · ")}
                    </p>
                    <p className="text-[11px] text-gold/80">
                      {m.studios.nodes[0]?.name}
                    </p>
                  </div>
                </Link>
              ))}
            </div>
          </section>

          <section>
            <SectionTitle glyph="类" title="Genres" />
            <div className="glass flex flex-wrap gap-2 rounded-2xl p-4">
              {GENRES.map((g) => (
                <Link
                  key={g}
                  href={`/search?genre=${encodeURIComponent(g)}`}
                  className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-mist/80 transition hover:border-jade/50 hover:text-jade"
                >
                  {g}
                </Link>
              ))}
            </div>
          </section>
        </aside>
      </div>
    </main>
  );
}
