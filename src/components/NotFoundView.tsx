import Link from "next/link";

/** The "page not found" screen (app/not-found.tsx), also shown when Proxy finds no such show or episode. */
export function NotFoundView() {
  return (
    <main className="mx-auto mt-16 max-w-lg px-3 text-center sm:px-6">
      <div className="glass rounded-2xl p-10">
        <p className="font-brush text-5xl text-gold/80">无</p>
        <h1 className="mt-4 font-display text-2xl font-bold text-white">Nothing beyond these clouds</h1>
        <p className="mt-3 text-sm text-mist/70">
          This page doesn&apos;t exist on Yunhai. The show may not be a donghua, or the episode isn&apos;t
          on Yunhai.
        </p>
        <div className="mt-6 flex justify-center gap-3">
          <Link
            href="/search"
            className="cut-corner-sm border border-jade/50 bg-jade/15 px-5 py-2 text-sm font-semibold text-jade transition hover:bg-jade/25"
          >
            Browse donghua
          </Link>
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
