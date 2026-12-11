import type { Metadata } from "next";
import { watchMetadata } from "@/lib/seo";
import { notFound, permanentRedirect } from "next/navigation";
import { isLocalId, movedTarget } from "@/lib/local-shows";
import { Suspense } from "react";
import { getWatchView } from "@/lib/views";
import { WatchBody } from "@/components/WatchBody";

export async function generateMetadata(
  props: PageProps<"/anime/[id]/watch/[ep]">,
): Promise<Metadata> {
  const { id, ep } = await props.params;
  return watchMetadata(Number(id), Number(ep));
}

export default function WatchPage(props: PageProps<"/anime/[id]/watch/[ep]">) {
  return (
    <main className="mx-auto mt-8 max-w-[1320px] px-3 sm:px-6">
      <Suspense
        fallback={
          <div className="aspect-video animate-pulse rounded-2xl bg-white/[0.04]" />
        }
      >
        <Player params={props.params} />
      </Suspense>
    </main>
  );
}

async function Player({
  params,
}: {
  params: PageProps<"/anime/[id]/watch/[ep]">["params"];
}) {
  const { id, ep } = await params;
  const view = await getWatchView(Number(id), Number(ep));
  if (!view) {
    const to = isLocalId(Number(id)) ? await movedTarget(Number(id)) : null;
    if (to) permanentRedirect(`/anime/${to}/watch/${ep}`);
    notFound();
  }
  return <WatchBody view={view} showHref={`/anime/${view.media.id}`} watchBase={`/anime/${view.media.id}/watch`} />;
}
