import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import {
  accountsEnabled,
  createClient,
  getViewer,
} from "@/lib/supabase/server";
import { SectionTitle } from "@/components/ui";
import { showHref } from "@/lib/links";
import { pagePaths } from "@/lib/model/paths";
import { HistoryCard, type HistoryRow } from "@/components/HistoryCard";
import { GuestMe } from "@/components/guest";
import { Avatar } from "@/components/Avatar";
import { defaultAvatar } from "@/lib/avatars";
import {
  clearHistory,
  removeBookmark,
  removeHistory,
  signOut,
} from "../account-actions";

export const metadata = { title: "My list", robots: { index: false } };

export default function MePage() {
  return (
    <main className="mx-auto mt-10 max-w-[1320px] px-3 sm:px-6">
      <Suspense
        fallback={
          <div className="h-64 animate-pulse rounded-2xl bg-white/[0.03]" />
        }
      >
        <Me />
      </Suspense>
    </main>
  );
}

type BookmarkRow = {
  media_id: number;
  title: string;
  cover: string | null;
  created_at: string;
};

async function Me() {
  const viewer = accountsEnabled ? await getViewer() : null;
  if (!viewer) return <GuestMe accounts={accountsEnabled} />;
  const fallbackAvatar = viewer.character
    ? null
    : await defaultAvatar(viewer.id);

  const supabase = await createClient();
  const [bm, hist] = await Promise.all([
    supabase
      .from("bookmarks")
      .select("media_id,title,cover,created_at")
      .order("created_at", { ascending: false })
      .limit(200),
    supabase
      .from("watch_history")
      .select("media_id,title,cover,last_episode,updated_at")
      .order("updated_at", { ascending: false })
      .limit(60),
  ]);
  const bookmarks = (bm.data ?? []) as BookmarkRow[];
  const history = (hist.data ?? []) as HistoryRow[];
  const paths = await pagePaths(bookmarks.map((b) => b.media_id));

  return (
    <div className="space-y-14">
      <div className="glass flex flex-wrap items-center gap-4 rounded-2xl p-5">
        <Link
          href="/me/profile"
          aria-label="Edit profile"
          className="cut-corner-sm relative grid h-14 w-14 shrink-0 place-items-center overflow-hidden border border-gold/40 bg-gold/10"
        >
          <Avatar
            sources={[
              viewer.character?.image,
              viewer.photo,
              fallbackAvatar?.image,
            ]}
            fallback={
              <span className="font-display text-2xl font-bold text-gold">
                {(viewer.name ?? viewer.email ?? "?").charAt(0).toUpperCase()}
              </span>
            }
            size={56}
          />
        </Link>
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-3xl font-bold text-white">
            {viewer.name ?? "My list"}
          </h1>
          <p className="truncate text-sm text-mist/55">{viewer.email}</p>
        </div>
        <Link
          href="/me/profile"
          className="rounded-xl border border-gold/40 bg-gold/10 px-4 py-2 text-sm font-semibold text-gold transition hover:bg-gold hover:text-ink"
        >
          Edit profile
        </Link>
        <form action={signOut}>
          <button className="rounded-xl border border-white/10 px-4 py-2 text-sm text-mist/70 transition hover:text-white">
            Sign out
          </button>
        </form>
      </div>

      <section>
        <SectionTitle
          id="bookmarks"
          glyph="藏"
          title="My List"
          sub={`${bookmarks.length} saved`}
        />
        {bookmarks.length ? (
          <div className="grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-4 lg:grid-cols-6">
            {bookmarks.map((b) => (
              <div key={b.media_id} className="group relative">
                <Link href={showHref(b.media_id, paths)} className="block">
                  <div className="cut-corner relative aspect-[2/3] overflow-hidden bg-ink-2 transition group-hover:-translate-y-1">
                    {b.cover && (
                      <Image
                        src={b.cover}
                        alt={`${b.title} poster`}
                        fill
                        sizes="200px"
                        className="object-cover"
                      />
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/70 to-transparent" />
                  </div>
                  <p className="mt-2.5 line-clamp-2 text-[13.5px] font-semibold text-white/90 group-hover:text-jade">
                    {b.title}
                  </p>
                </Link>
                <form
                  action={removeBookmark}
                  className="absolute right-2 top-2"
                >
                  <input type="hidden" name="mediaId" value={b.media_id} />
                  <button
                    aria-label={`Remove ${b.title} from my list`}
                    className="grid h-8 w-8 place-items-center rounded-lg bg-black/55 text-white/80 opacity-100 backdrop-blur transition hover:bg-cinnabar sm:opacity-0 sm:group-hover:opacity-100"
                  >
                    ✕
                  </button>
                </form>
              </div>
            ))}
          </div>
        ) : (
          <p className="glass rounded-2xl p-8 text-center text-sm text-mist/55">
            Nothing saved yet. Tap <b className="text-white">Add to my list</b>{" "}
            on any show.
          </p>
        )}
      </section>

      <section>
        <SectionTitle
          id="history"
          glyph="史"
          title="History"
          sub="Shows and episodes you opened"
          action={
            history.length ? (
              <form action={clearHistory}>
                <button className="shrink-0 text-xs font-semibold uppercase tracking-wider text-cinnabar hover:text-white">
                  Clear all
                </button>
              </form>
            ) : null
          }
        />
        {history.length ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {history.map((h) => (
              <div key={h.media_id} className="relative [&>a]:w-full">
                <HistoryCard row={h} />
                <form action={removeHistory} className="absolute right-2 top-2">
                  <input type="hidden" name="mediaId" value={h.media_id} />
                  <button
                    aria-label={`Remove ${h.title} from history`}
                    className="rounded-md px-1.5 text-xs text-mist/40 hover:text-cinnabar"
                  >
                    ✕
                  </button>
                </form>
              </div>
            ))}
          </div>
        ) : (
          <p className="glass rounded-2xl p-8 text-center text-sm text-mist/55">
            Shows you open will appear here.
          </p>
        )}
      </section>
    </div>
  );
}
