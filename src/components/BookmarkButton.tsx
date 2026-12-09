"use client";

import { useOptimistic, useState, useTransition } from "react";
import { setBookmark } from "@/app/account-actions";
import {
  setGuestBookmark,
  useGuestBookmarks,
  useHydrated,
} from "@/lib/guest-store";

type Show = { mediaId: number; title: string; cover: string | null };

function Icon({ on }: { on: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-4 w-4"
      fill={on ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden
    >
      <path d="M6 3h12v18l-6-4.5L6 21z" strokeLinejoin="round" />
    </svg>
  );
}

const cls = (on: boolean) =>
  `cut-corner-sm flex w-full items-center justify-center gap-2 border py-2.5 text-sm font-semibold transition ${
    on
      ? "border-gold/50 bg-gold/15 text-gold hover:bg-gold/25"
      : "border-white/15 bg-white/[0.05] text-white hover:bg-white/10"
  }`;

export function BookmarkButton({
  show,
  initial,
  signedIn,
}: {
  show: Show;
  initial: boolean;
  signedIn: boolean;
}) {
  return signedIn ? (
    <AccountBookmark show={show} initial={initial} />
  ) : (
    <GuestBookmark show={show} />
  );
}

/** Signed in: saved to the account (Supabase). */
function AccountBookmark({ show, initial }: { show: Show; initial: boolean }) {
  const [saved, setSaved] = useState(initial);
  const [optimistic, setOptimistic] = useOptimistic(saved);
  const [pending, start] = useTransition();
  const [error, setError] = useState(false);

  return (
    <>
      <button
        aria-pressed={optimistic}
        disabled={pending}
        onClick={() =>
          start(async () => {
            const next = !saved;
            setOptimistic(next);
            setError(false);
            try {
              const result = await setBookmark(show, next);
              if (result !== null) setSaved(result);
            } catch {
              setError(true);
            }
          })
        }
        className={cls(optimistic)}
      >
        <Icon on={optimistic} /> {optimistic ? "In my list" : "Add to my list"}
      </button>
      {error && (
        <p className="mt-1 text-center text-xs text-cinnabar">
          Couldn&apos;t save. Try again.
        </p>
      )}
    </>
  );
}

/** Guest: saved in this browser. */
function GuestBookmark({ show }: { show: Show }) {
  const hydrated = useHydrated();
  const list = useGuestBookmarks();
  const saved = hydrated && list.some((b) => b.media_id === show.mediaId);
  return (
    <button
      aria-pressed={saved}
      onClick={() => setGuestBookmark(show, !saved)}
      className={cls(saved)}
    >
      <Icon on={saved} /> {saved ? "In my list" : "Add to my list"}
    </button>
  );
}
