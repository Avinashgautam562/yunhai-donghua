import Link from "next/link";
import { Suspense } from "react";
import { GENRES } from "@/lib/anilist";
import { searchDonghua } from "@/lib/search";
import { statusOf } from "@/lib/format";
import { PosterCard, SectionTitle } from "@/components/ui";
import { SearchBox } from "@/components/SearchBox";
import { pageMeta } from "@/lib/site";

export const metadata = pageMeta({
  title: "Browse donghua",
  description: "Browse and search Chinese anime (donghua) by title or genre, and see which have episodes on Yunhai.",
  path: "/search",
});

export default function SearchPage(props: PageProps<"/search">) {
  return (
    <main className="mx-auto mt-10 max-w-[1320px] px-3 sm:px-6">
      <Suspense fallback={<GridSkeleton />}>
        <Results searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}

async function Results({
  searchParams,
}: {
  searchParams: PageProps<"/search">["searchParams"];
}) {
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 80) : "";
  const genre =
    typeof sp.genre === "string" && GENRES.includes(sp.genre) ? sp.genre : "";
  const { results, failed } = await searchDonghua(q, genre);

  return (
    <>
      <SectionTitle
        glyph="寻"
        title={q ? `Results for “${q}”` : genre ? genre : "Browse Donghua"}
        sub={`${results.length} titles`}
      />
      <div className="glass mb-8 space-y-4 rounded-2xl p-4">
        <div className="max-w-md">
          <SearchBox defaultValue={q} />
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/search"
            className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
              !genre
                ? "border-jade/60 text-jade"
                : "border-white/10 text-mist/70 hover:text-jade"
            }`}
          >
            All
          </Link>
          {GENRES.map((g) => (
            <Link
              key={g}
              href={`/search?genre=${encodeURIComponent(g)}`}
              className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                g === genre
                  ? "border-jade/60 bg-jade/10 text-jade"
                  : "border-white/10 text-mist/70 hover:text-jade"
              }`}
            >
              {g}
            </Link>
          ))}
        </div>
      </div>
      {failed && (
        <p className="glass mb-6 rounded-2xl p-4 text-center text-sm text-mist/70">
          {results.length
            ? "The full donghua search isn't answering right now, so these are only shows on Yunhai."
            : "Search can't reach the donghua database right now."}{" "}
          <Link
            href={`/search?${new URLSearchParams({ ...(q && { q }), ...(genre && { genre }) })}`}
            className="text-jade hover:underline"
          >
            Try again
          </Link>
        </p>
      )}
      {results.length === 0 ? (
        !failed && (
          <p className="glass rounded-2xl p-10 text-center text-mist/60">
            Nothing found{q && <> for “{q}”</>}. Try the English or Chinese name, or pinyin like “xian ni”.
          </p>
        )
      ) : (
        <div className="grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-4 lg:grid-cols-6">
          {results.map((m) => (
            <PosterCard key={m.id} media={m} caption={statusOf(m.status)} />
          ))}
        </div>
      )}
    </>
  );
}

function GridSkeleton() {
  return (
    <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-6">
      {Array.from({ length: 12 }).map((_, i) => (
        <div
          key={i}
          className="cut-corner aspect-[2/3] animate-pulse bg-white/[0.05]"
        />
      ))}
    </div>
  );
}
