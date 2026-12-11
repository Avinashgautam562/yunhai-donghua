import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { showMetadata } from "@/lib/seo";
import { getShowView } from "@/lib/views";
import { getModelShow } from "@/lib/model/read";
import { ShowBody } from "@/components/ShowBody";
import { SeasonNav } from "@/components/SeasonNav";

/** One season, arc, special or film of a show (data model step 4; hidden from search engines). */
export async function generateMetadata(props: PageProps<"/donghua/[slug]/[season]">): Promise<Metadata> {
  const { slug, season: key } = await props.params;
  const show = await getModelShow(slug);
  const season = show?.seasons.find((s) => s.key === key);
  if (!season?.pageId) return { robots: { index: false, follow: false } };
  return { ...(await showMetadata(season.pageId)), robots: { index: false, follow: false } };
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
    />
  );
}
