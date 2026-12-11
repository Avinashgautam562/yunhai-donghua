import Image from "next/image";
import Link from "next/link";
import { episodeJsonLd } from "@/lib/seo";
import { JsonLd } from "@/components/JsonLd";
import type { getWatchView } from "@/lib/views";
import { titleOf } from "@/lib/format";
import { SectionTitle } from "@/components/ui";
import { RecordView } from "@/components/RecordView";
import { accountsEnabled } from "@/lib/supabase/server";
import { EpisodePlayer } from "@/components/EpisodePlayer";
import { WatchLayout } from "@/components/WatchLayout";
import { ComingNote } from "@/components/ComingNote";
import { NotifyButton } from "@/components/NotifyButton";

type WatchView = NonNullable<Awaited<ReturnType<typeof getWatchView>>>;

/**
 * The body of a watch page: today's /anime/<id>/watch/<ep>, and /donghua/<slug>/<season>/<ep>.
 * `showHref` is the show (or season) page; `watchBase` + "/<ep>" is an episode.
 */
export function WatchBody({ view, showHref, watchBase }: { view: WatchView; showHref: string; watchBase: string }) {
  const { media: m, episode, sources, prev, next, episodes, coming } = view;

  const thumb = episodes.find((e) => e.episode === episode)?.thumbnail;
  const main = (
      <>
        <JsonLd data={episodeJsonLd(m, episode, thumb, { url: `${watchBase}/${episode}`, seriesUrl: showHref })} />
        <RecordView
          accounts={accountsEnabled}
          mediaId={m.id}
          title={titleOf(m)}
          cover={m.coverImage.large}
          episode={episode}
        />
        <nav className="mb-4 text-xs text-mist/50">
          <Link href="/" className="hover:text-jade">
            Home
          </Link>{" "}
          /{" "}
          <Link href={showHref} className="hover:text-jade">
            {titleOf(m)}
          </Link>{" "}
          / Episode {episode}
        </nav>

        <EpisodePlayer
          sources={sources}
          title={`${titleOf(m)} episode ${episode}`}
          ctx={{
            mediaId: m.id,
            episode,
            next: next
              ? { episode: next.episode, href: `${watchBase}/${next.episode}` }
              : null,
            showHref,
            coming,
          }}
        />

        <div className="mt-5 flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="font-display text-3xl font-bold text-white">
              {titleOf(m)}{" "}
              <span className="text-gold">· Episode {episode}</span>
            </h1>
            {sources.length > 1 && (
              <p className="mt-1 text-sm text-mist/55">
                {sources.length} servers · switch any time below the player
              </p>
            )}
          </div>
          <div className="flex gap-2">
            {prev ? (
              <Link
                href={`${watchBase}/${prev.episode}`}
                className="cut-corner-sm border border-white/15 bg-white/5 px-4 py-2 text-sm font-semibold text-white hover:bg-white/10"
              >
                ← Ep {prev.episode}
              </Link>
            ) : null}
            {next ? (
              <Link
                href={`${watchBase}/${next.episode}`}
                className="cut-corner-sm bg-jade px-4 py-2 text-sm font-bold text-ink hover:bg-white"
              >
                Ep {next.episode} →
              </Link>
            ) : null}
          </div>
        </div>
        {!next && coming && <ComingNote coming={coming} />}
        {!next && m.status === "RELEASING" && (
          <div className="mt-3 max-w-sm">
            <NotifyButton mediaId={m.id} />
          </div>
        )}
      </>
  );

  const aside = (
      <>
        <SectionTitle glyph="集" title="Episodes" />
        <div className="glass grid max-h-[560px] grid-cols-4 gap-2 overflow-y-auto rounded-2xl p-3">
          {[...episodes].reverse().map((v) => (
            <Link
              key={v.episode}
              href={`${watchBase}/${v.episode}`}
              className={`rounded-lg py-2 text-center text-sm font-semibold transition ${
                v.episode === episode
                  ? "bg-cinnabar text-white"
                  : "bg-white/[0.04] text-mist/80 hover:bg-white/[0.09] hover:text-white"
              }`}
            >
              {v.episode}
            </Link>
          ))}
        </div>
        <Link
          href={showHref}
          className="glass mt-4 flex items-center gap-3 rounded-2xl p-3 hover:border-jade/40"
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
            <p className="truncate text-sm font-semibold text-white">
              {titleOf(m)}
            </p>
            <p className="text-xs text-mist/50">
              Show details & all episodes →
            </p>
          </div>
        </Link>
      </>
  );

  return <WatchLayout main={main} aside={aside} />;
}
