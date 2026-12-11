import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { showMetadata } from "@/lib/seo";
import { getShowView } from "@/lib/views";
import { defaultSeason, getModelShow } from "@/lib/model/read";
import { ShowBody } from "@/components/ShowBody";
import { SeasonNav } from "@/components/SeasonNav";

/** One season, arc, special or film of a show. The season the show page opens on points its canonical URL there. */
export async function generateMetadata(props: PageProps<"/donghua/[slug]/[season]">): Promise<Metadata> {
  const { slug, season: key } = await props.params;
  const show = await getModelShow(slug);
  const season = show?.seasons.find((s) => s.key === key);
  if (!show || !season?.pageId) return { title: "Not found", robots: { index: false } };
  const path = defaultSeason(show)?.key === season.key ? `/donghua/${show.slug}` : `/donghua/${show.slug}/${season.key}`;
  return showMetadata(season.pageId, { path });
}

export default function DonghuaSeasonPage(props: PageProps<"/donghua/[slug]/[season]">) {
  return (
    <Suspense fallback={<div className="mx-auto mt-10 h-96 max-w-[1320px] animate-pulse rounded-2xl bg-white/[0.04]" />}>
      <Season params={props.params} />
    </Suspense>
  );
}

async function Season({ params }: { params: PageProps<"/donghua/[slug]/[season]">["params"] }) {
  const { slug, season: key } = await params;
  const show = await getModelShow(slug);
  const season = show?.seasons.find((s) => s.key === key);
  if (!show || !season?.pageId) notFound();
  const view = await getShowView(season.pageId);
  if (!view) notFound();
  return (
    <ShowBody
      view={view}
      watchBase={`/donghua/${show.slug}/${season.key}`}
      seasonNav={<SeasonNav show={show} current={season} />}
      ld={{ url: defaultSeason(show)?.key === season.key ? `/donghua/${show.slug}` : `/donghua/${show.slug}/${season.key}` }}
    />
  );
}
