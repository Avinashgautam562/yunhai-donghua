import Link from "next/link";
import { Suspense } from "react";
import {
  BROWSE_PAGE_SIZE,
  BROWSE_SORTS,
  BROWSE_STATUSES,
  countMedia,
  GENRES,
  type BrowseFilter,
  type BrowseSort,
  type BrowseStatus,
} from "@/lib/anilist";
import { searchDonghua } from "@/lib/search";
import { statusOf } from "@/lib/format";
import { PosterCard, SectionTitle } from "@/components/ui";
import { showHref } from "@/lib/links";
import { pagePaths } from "@/lib/model/paths";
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

const SORT_LABEL: Record<BrowseSort, string> = {
  popular: "Popular",
  score: "Top score",
  newest: "Newest",
};
const STATUS_LABEL: Record<BrowseStatus, string> = {
  airing: "Airing",
  finished: "Finished",
  upcoming: "Upcoming",
  hiatus: "On hiatus",
};

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

async function Results({
  searchParams,
}: {
  searchParams: PageProps<"/search">["searchParams"];
}) {
  const sp = await searchParams;
  const q = one(sp.q).trim().slice(0, 80);
  const genre = GENRES.includes(one(sp.genre)) ? one(sp.genre) : "";
  const sort = (Object.hasOwn(BROWSE_SORTS, one(sp.sort)) ? one(sp.sort) : "") as BrowseSort | "";
  const status = (Object.hasOwn(BROWSE_STATUSES, one(sp.status)) ? one(sp.status) : "") as BrowseStatus | "";
  const playable = one(sp.playable) === "1";
  const page = Math.min(Math.max(1, Math.floor(Number(one(sp.page)) || 1)), 200);
  const query = { q, genre, sort, status, playable, page };
  const { results, total, hasNextPage, failed } = await searchDonghua(query);
  const paths = await pagePaths(results.map((m) => m.id));

  /** This page's address with some filters changed; any change but the page number starts again at page 1. */
  const href = (change: Partial<Record<"q" | "genre" | "sort" | "status" | "playable" | "page", string>>) => {
    const next: Record<string, string> = {
      q,
      genre,
      sort,
      status,
      playable: playable ? "1" : "",
      page: "",
      ...change,
    };
    if (!("page" in change)) next.page = "";
    if (next.page === "1") next.page = "";
    const qs = new URLSearchParams(Object.entries(next).filter(([, v]) => v)).toString();
    return qs ? `/search?${qs}` : "/search";
  };

  const heading = q
    ? `Results for “${q}”`
    : [playable ? "On Yunhai" : "", genre, status ? STATUS_LABEL[status] : ""]
        .filter(Boolean)
        .join(" · ") || "Browse Donghua";

  return (
    <>
      <SectionTitle
        glyph="寻"
        title={heading}
        sub={
          total != null ? (
            <TitleCount n={total} page={page} />
          ) : (
            <Suspense fallback={<>Counting titles…</>}>
              <ExactCount filter={{ q, genre, sort, status }} page={page} />
            </Suspense>
          )
        }
      />
      <div className="glass mb-8 space-y-4 rounded-2xl p-4">
        <div className="max-w-md">
          <SearchBox defaultValue={q} />
        </div>
        <FilterRow label="Show">
          <Pill href={href({ playable: "" })} on={!playable}>
            All donghua
          </Pill>
          <Pill href={href({ playable: "1" })} on={playable}>
            ▶ Playable on Yunhai
          </Pill>
        </FilterRow>
        <FilterRow label="Sort">
          {q && (
            <Pill href={href({ sort: "" })} on={!sort}>
              Best match
            </Pill>
          )}
          {(Object.keys(SORT_LABEL) as BrowseSort[]).map((k) => (
            <Pill
              key={k}
              href={href({ sort: k === "popular" && !q ? "" : k })}
              on={sort === k || (!q && !sort && k === "popular")}
            >
              {SORT_LABEL[k]}
            </Pill>
          ))}
        </FilterRow>
        <FilterRow label="Status">
          <Pill href={href({ status: "" })} on={!status}>
            Any
          </Pill>
          {(Object.keys(STATUS_LABEL) as BrowseStatus[]).map((k) => (
            <Pill key={k} href={href({ status: k })} on={status === k}>
              {STATUS_LABEL[k]}
            </Pill>
          ))}
        </FilterRow>
        <FilterRow label="Genre">
          <Pill href={href({ genre: "" })} on={!genre}>
            All
          </Pill>
          {GENRES.map((g) => (
            <Pill key={g} href={href({ genre: g })} on={g === genre}>
              {g}
            </Pill>
          ))}
        </FilterRow>
      </div>
      {failed && (
        <p className="glass mb-6 rounded-2xl p-4 text-center text-sm text-mist/70">
          {results.length
            ? "The full donghua search isn't answering right now, so these are only shows on Yunhai."
            : "Search can't reach the donghua database right now."}{" "}
          <Link href={href({ page: String(page) })} className="text-jade hover:underline">
            Try again
          </Link>
        </p>
      )}
      {results.length === 0 ? (
        !failed && (
          <p className="glass rounded-2xl p-10 text-center text-mist/60">
            {page > 1 ? (
              <>No more titles. <Link href={href({})} className="text-jade hover:underline">Back to page 1</Link></>
            ) : (
              <>
                Nothing found{q && <> for “{q}”</>}. Try the English or Chinese name, or pinyin like “xian ni”.
              </>
            )}
          </p>
        )
      ) : (
        <div className="grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-4 lg:grid-cols-6">
          {results.map((m) => (
            <PosterCard key={m.id} media={m} href={showHref(m.id, paths)} caption={statusOf(m.status)} />
          ))}
        </div>
      )}
      {(page > 1 || hasNextPage) && (
        <nav aria-label="Pages" className="mt-10 flex items-center justify-center gap-3 text-sm">
          {page > 1 ? (
            <Link
              href={href({ page: String(page - 1) })}
              rel="prev"
              className="cut-corner-sm border border-white/15 bg-white/5 px-4 py-2 font-semibold text-white hover:bg-white/10"
            >
              ← Previous
            </Link>
          ) : null}
          <span className="text-mist/60">Page {page}</span>
          {hasNextPage ? (
            <Link
              href={href({ page: String(page + 1) })}
              rel="next"
              className="cut-corner-sm bg-jade px-4 py-2 font-bold text-ink hover:bg-white"
            >
              Next →
            </Link>
          ) : null}
        </nav>
      )}
    </>
  );
}

function TitleCount({ n, page }: { n: number; page: number }) {
  const pages = Math.max(1, Math.ceil(n / BROWSE_PAGE_SIZE));
  return (
    <>
      {n.toLocaleString("en-US")} {n === 1 ? "title" : "titles"}
      {pages > 1 && ` · page ${page} of ${pages}`}
    </>
  );
}

/** For filters AniList won't count (5,000+ reported): the exact number, cached for a day. */
async function ExactCount({ filter, page }: { filter: BrowseFilter; page: number }) {
  const n = await countMedia(filter).catch(() => null);
  return n == null ? <>Page {page}</> : <TitleCount n={n} page={page} />;
}

function FilterRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="mr-1 min-w-[52px] text-[11px] font-semibold uppercase tracking-wider text-mist/45">
        {label}
      </span>
      {children}
    </div>
  );
}

function Pill({ href, on, children }: { href: string; on: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={on ? "true" : undefined}
      className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
        on ? "border-jade/60 bg-jade/10 text-jade" : "border-white/10 text-mist/70 hover:text-jade"
      }`}
    >
      {children}
    </Link>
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
