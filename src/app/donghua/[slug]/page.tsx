import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { showMetadata } from "@/lib/seo";
import { getShowView } from "@/lib/views";
import { defaultSeason, getModelShow, showName } from "@/lib/model/read";
import { ShowBody } from "@/components/ShowBody";
import { SeasonNav } from "@/components/SeasonNav";

/**
 * A show under its own name, opening on its newest season with videos. Its canonical URL; that season's own page
 * (/donghua/<slug>/<season>) points here.
 */
export async function generateMetadata(props: PageProps<"/donghua/[slug]">): Promise<Metadata> {
  const { slug } = await props.params;
  const show = await getModelShow(slug);
  const season = show && defaultSeason(show);
  if (!show || !season?.pageId) return { title: "Not found", robots: { index: false } };
  return showMetadata(season.pageId, { path: `/donghua/${show.slug}`, title: showName(show) });
}

export default function DonghuaShowPage(props: PageProps<"/donghua/[slug]">) {
  return (
    <Suspense fallback={<div className="mx-auto mt-10 h-96 max-w-[1320px] animate-pulse rounded-2xl bg-white/[0.04]" />}>
      <Show params={props.params} />
    </Suspense>
  );
}

async function Show({ params }: { params: PageProps<"/donghua/[slug]">["params"] }) {
  const { slug } = await params;
  const show = await getModelShow(slug);
  const season = show && defaultSeason(show);
  if (!show || !season?.pageId) notFound();
  const view = await getShowView(season.pageId);
  if (!view) notFound();
  return (
    <ShowBody
      view={view}
      watchBase={`/donghua/${show.slug}/${season.key}`}
      seasonNav={<SeasonNav show={show} current={season} />}
      ld={{ url: `/donghua/${show.slug}`, name: showName(show) }}
    />
  );
}
