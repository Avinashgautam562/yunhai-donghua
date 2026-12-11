import Image from "next/image";
import Link from "next/link";
import { GENRES } from "@/lib/anilist";
import { getHomeView } from "@/lib/views";
import { statusOf, titleOf } from "@/lib/format";
import { Hero } from "@/components/Hero";
import { WeeklySchedule } from "@/components/WeeklySchedule";
import { Rankings } from "@/components/Rankings";
import { PosterCard, SectionTitle } from "@/components/ui";
import { TimeAgo } from "@/components/time";
import { ContinueWatching } from "@/components/ContinueWatching";
import { Suspense } from "react";
import { pageMeta } from "@/lib/site";

export const metadata = pageMeta({
  description:
    "Donghua (Chinese anime) airing schedules, show guides and official free episodes from the studios' own YouTube channels.",
  path: "/",
});

export default async function Home() {
  const data = await getHomeView();

  return (
    <main>
      <Hero slides={data.hero} />

      <div className="mx-auto mt-12 grid max-w-[1320px] gap-10 px-3 sm:px-6 lg:grid-cols-[1fr_340px]">
        <div className="min-w-0 space-y-14">
          <Suspense fallback={null}>
            <ContinueWatching />
          </Suspense>
          <section>
            <SectionTitle
              id="latest"
              glyph="新"
              title="Latest Release"
              sub="Newest episodes that aired · ▶ plays on Yunhai"
              action={
                <Link
                  href="/search"
                  className="shrink-0 text-xs font-semibold uppercase tracking-wider text-jade hover:text-white"
                >
                  Browse all →
                </Link>
              }
            />
            <div className="grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-3 md:grid-cols-4">
              {data.latest.map((a, i) => (
                <PosterCard
                  key={a.media.id}
                  media={a.media}
                  priority={i < 4}
                  badge={a.playable ? `▶ Ep ${a.episode}` : `Ep ${a.episode}`}
                  badgeMuted={!a.playable}
                  href={
                    a.playable
                      ? `/anime/${a.media.id}/watch/${a.episode}`
                      : undefined
                  }
                  caption={
                    a.playable ? (
                      <>
                        <span className="font-semibold text-jade">
                          On Yunhai
                        </span>{" "}
                        · <TimeAgo at={a.airingAt} />
                      </>
                    ) : (
                      <>
                        <span>
                          Aired <TimeAgo at={a.airingAt} />
                        </span>
                        <span className="block font-semibold text-mist/40">
                          Not on Yunhai yet
                        </span>
                      </>
                    )
                  }
                />
              ))}
            </div>
          </section>

          <section>
            <SectionTitle
              id="schedule"
              glyph="期"
              title="Weekly Schedule"
              sub="Upcoming and aired this week"
            />
            <WeeklySchedule items={data.schedule} />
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
                  href={`/anime/${m.id}`}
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
