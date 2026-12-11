import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { watchMetadata } from "@/lib/seo";
import { getWatchView } from "@/lib/views";
import { getModelShow } from "@/lib/model/read";
import { WatchBody } from "@/components/WatchBody";

/** Watching an episode of a season (data model step 4; hidden from search engines). */
export async function generateMetadata(props: PageProps<"/donghua/[slug]/[season]/[ep]">): Promise<Metadata> {
  const { slug, season: key, ep } = await props.params;
  const show = await getModelShow(slug);
  const season = show?.seasons.find((s) => s.key === key);
  if (!season?.pageId) return { robots: { index: false, follow: false } };
  return { ...(await watchMetadata(season.pageId, Number(ep))), robots: { index: false, follow: false } };
}

export default function DonghuaWatchPage(props: PageProps<"/donghua/[slug]/[season]/[ep]">) {
  return (
    <main className="mx-auto mt-8 max-w-[1320px] px-3 sm:px-6">
      <Suspense fallback={<div className="aspect-video animate-pulse rounded-2xl bg-white/[0.04]" />}>
        <Player params={props.params} />
      </Suspense>
    </main>
  );
}

async function Player({ params }: { params: PageProps<"/donghua/[slug]/[season]/[ep]">["params"] }) {
  const { slug, season: key, ep } = await params;
  const show = await getModelShow(slug);
  const season = show?.seasons.find((s) => s.key === key);
  if (!show || !season?.pageId || !/^\d{1,5}$/.test(ep)) notFound();
  const view = await getWatchView(season.pageId, Number(ep));
  if (!view) notFound();
  const base = `/donghua/${show.slug}/${season.key}`;
  return <WatchBody view={view} showHref={base} watchBase={base} />;
}
