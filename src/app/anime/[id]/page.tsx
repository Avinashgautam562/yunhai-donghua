import type { Metadata } from "next";
import { showMetadata } from "@/lib/seo";
import { notFound, permanentRedirect } from "next/navigation";
import { isLocalId, movedTarget } from "@/lib/local-shows";
import { Suspense } from "react";
import { getShowView } from "@/lib/views";
import { ShowBody } from "@/components/ShowBody";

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
  return <ShowBody view={view} watchBase={`/anime/${view.media.id}/watch`} />;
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
