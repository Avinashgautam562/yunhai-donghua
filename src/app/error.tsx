"use client";

import Link from "next/link";

/** Shown instead of a blank error screen when a page fails (for example AniList being down). */
export default function Error({ retry }: { error: unknown; retry: () => void }) {
  return (
    <main className="mx-auto mt-16 max-w-lg px-3 text-center sm:px-6">
      <div className="glass rounded-2xl p-10">
        <p className="font-brush text-5xl text-gold/80">雾</p>
        <h1 className="mt-4 font-display text-2xl font-bold text-white">Lost in the clouds</h1>
        <p className="mt-3 text-sm text-mist/70">
          This page couldn&apos;t load right now. The show database may be busy. Please try again in a
          moment.
        </p>
        <div className="mt-6 flex justify-center gap-3">
          <button
            onClick={() => retry()}
            className="cut-corner-sm border border-jade/50 bg-jade/15 px-5 py-2 text-sm font-semibold text-jade transition hover:bg-jade/25"
          >
            Try again
          </button>
          <Link
            href="/"
            className="cut-corner-sm border border-white/15 bg-white/[0.05] px-5 py-2 text-sm font-semibold text-white transition hover:bg-white/10"
          >
            Home
          </Link>
        </div>
      </div>
    </main>
  );
}
