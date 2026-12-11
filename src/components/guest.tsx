"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { importGuestData, saveAvatar } from "@/app/account-actions";
import {
  clearGuestData,
  clearGuestHistory,
  removeGuestHistory,
  setGuestAvatar,
  setGuestBookmark,
  takeGuestData,
  useGuestBookmarks,
  useGuestAvatar,
  useGuestHistory,
  useHydrated,
} from "@/lib/guest-store";
import { HistoryCard } from "./HistoryCard";
import { SignInLink } from "./SignInDialog";
import { SectionTitle } from "./ui";

/** Homepage "Continue Watching" from this browser's history. Renders nothing until there is some. */
export function GuestContinueWatching() {
  const history = useGuestHistory();
  if (!history.length) return null;
  return (
    <section>
      <SectionTitle
        glyph="续"
        title="Continue Watching"
        sub="Saved on this device"
        action={
          <Link
            href="/me#history"
            className="shrink-0 text-xs font-semibold uppercase tracking-wider text-jade hover:text-white"
          >
            History →
          </Link>
        }
      />
      <div className="scrollbar-none -mx-3 flex snap-x gap-3 overflow-x-auto px-3 pb-2">
        {history.slice(0, 8).map((r) => (
          <HistoryCard key={r.media_id} row={r} />
        ))}
      </div>
    </section>
  );
}

/** /me for visitors who aren't signed in. */
export function GuestMe({ accounts }: { accounts: boolean }) {
  const hydrated = useHydrated();
  const bookmarks = useGuestBookmarks();
  const history = useGuestHistory();
  const avatar = useGuestAvatar();

  if (!hydrated)
    return <div className="h-64 animate-pulse rounded-2xl bg-white/[0.03]" />;

  return (
    <div className="space-y-14">
      <div className="glass flex flex-wrap items-center gap-4 rounded-2xl p-5">
        <Link
          href="/me/profile"
          aria-label="Choose an avatar"
          className="cut-corner-sm relative grid h-14 w-14 shrink-0 place-items-center overflow-hidden border border-gold/40 bg-gold/10"
        >
          {avatar ? (
            <Image
              src={avatar.image}
              alt=""
              fill
              sizes="56px"
              className="object-cover object-top"
            />
          ) : (
            <span className="font-brush text-2xl text-gold">客</span>
          )}
        </Link>
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-3xl font-bold text-white">
            My list
          </h1>
          <p className="text-sm text-mist/55">
            Saved in this browser only.
            {accounts &&
              " Sign in to keep it safe and use it on your other devices."}
          </p>
        </div>
        <Link
          href="/me/profile"
          className="rounded-xl border border-gold/40 bg-gold/10 px-4 py-2.5 text-sm font-semibold text-gold transition hover:bg-gold hover:text-ink"
        >
          Profile &amp; backup
        </Link>
        {accounts && (
          <SignInLink
            next="/me"
            className="cut-corner-sm bg-jade px-5 py-2.5 text-sm font-bold text-ink transition hover:bg-white"
          >
            Sign in to sync
          </SignInLink>
        )}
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
                <Link href={`/anime/${b.media_id}`} className="block">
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
                <button
                  onClick={() =>
                    setGuestBookmark(
                      { mediaId: b.media_id, title: b.title, cover: b.cover },
                      false,
                    )
                  }
                  aria-label={`Remove ${b.title} from my list`}
                  className="absolute right-2 top-2 grid h-8 w-8 place-items-center rounded-lg bg-black/55 text-white/80 backdrop-blur transition hover:bg-cinnabar sm:opacity-0 sm:group-hover:opacity-100"
                >
                  ✕
                </button>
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
          sub="Shows and episodes you opened on this device"
          action={
            history.length ? (
              <button
                onClick={clearGuestHistory}
                className="shrink-0 text-xs font-semibold uppercase tracking-wider text-cinnabar hover:text-white"
              >
                Clear all
              </button>
            ) : null
          }
        />
        {history.length ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {history.map((h) => (
              <div key={h.media_id} className="relative [&>a]:w-full">
                <HistoryCard row={h} />
                <button
                  onClick={() => removeGuestHistory(h.media_id)}
                  aria-label={`Remove ${h.title} from history`}
                  className="absolute right-2 top-2 rounded-md px-1.5 text-xs text-mist/40 hover:text-cinnabar"
                >
                  ✕
                </button>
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

/**
 * Rendered for signed-in visitors. If this browser still has guest data, move it into the account once,
 * then clear it locally and refresh so the account list shows it.
 */
export function GuestSync({ hasAvatar }: { hasAvatar: boolean }) {
  const router = useRouter();
  const ran = useRef(false);
  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    const data = takeGuestData();
    let avatar: { id: number } | null = null;
    try {
      avatar = JSON.parse(localStorage.getItem("yunhai:avatar:v1") ?? "null");
    } catch {}
    const jobs: Promise<boolean>[] = [];
    if (data.bookmarks.length || data.history.length) {
      jobs.push(
        importGuestData(data).then((ok) => (ok && clearGuestData(), ok)),
      );
    }
    if (avatar?.id) {
      // keep the account's own avatar if it already has one
      jobs.push(
        (hasAvatar ? Promise.resolve(false) : saveAvatar(avatar.id)).then(
          (ok) => (setGuestAvatar(null), ok),
        ),
      );
    }
    if (!jobs.length) return;
    Promise.all(jobs)
      .then((r) => r.some(Boolean) && router.refresh())
      .catch(() => {});
  }, [router, hasAvatar]);
  return null;
}
