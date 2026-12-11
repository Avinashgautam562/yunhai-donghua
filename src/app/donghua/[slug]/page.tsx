import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { showMetadata } from "@/lib/seo";
import { getShowView } from "@/lib/views";
import { defaultSeason, getModelShow } from "@/lib/model/read";
import { ShowBody } from "@/components/ShowBody";
import { SeasonNav } from "@/components/SeasonNav";

/**
 * A show under its own name (data model step 4, in parallel with /anime/<id>, hidden from search engines).
 * Opens on the newest season with videos; the canonical URL is still that season's /anime/<id>.
 */
export async function generateMetadata(props: PageProps<"/donghua/[slug]">): Promise<Metadata> {
  const { slug } = await props.params;
  const show = await getModelShow(slug);
  const season = show && defaultSeason(show);
  if (!show || !season?.pageId) return { robots: { index: false, follow: false } };
  return { ...(await showMetadata(season.pageId)), robots: { index: false, follow: false } };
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
    />
  );
}
