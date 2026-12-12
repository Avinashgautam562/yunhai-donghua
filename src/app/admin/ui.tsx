import Image from "next/image";
import Link from "next/link";

/** Small building blocks shared by the admin pages. */

export function Stat({
  label,
  value,
  note,
  href,
}: {
  label: string;
  value: React.ReactNode;
  note?: React.ReactNode;
  href?: string;
}) {
  const body = (
    <>
      <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-mist/50">
        {label}
      </p>
      <p className="mt-1 font-display text-3xl font-bold text-white">{value}</p>
      {note && <p className="mt-0.5 text-xs text-mist/50">{note}</p>}
    </>
  );
  const cls = "glass block rounded-2xl p-4";
  return href ? (
    <Link href={href} className={`${cls} transition hover:border-jade/40`}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

const TONES = {
  jade: "border-jade/40 bg-jade/10 text-jade",
  gold: "border-gold/40 bg-gold/10 text-gold",
  red: "border-cinnabar/40 bg-cinnabar/10 text-cinnabar",
  mist: "border-white/15 bg-white/[0.04] text-mist/70",
};

export function Pill({
  tone = "mist",
  children,
}: {
  tone?: keyof typeof TONES;
  children: React.ReactNode;
}) {
  return (
    <span
      className={`inline-block rounded-md border px-1.5 py-0.5 text-[11px] font-semibold ${TONES[tone]}`}
    >
      {children}
    </span>
  );
}

export function Cover({
  src,
  w = 32,
}: {
  src: string | null | undefined;
  w?: number;
}) {
  return (
    <span
      className="cut-corner-sm relative block shrink-0 overflow-hidden bg-white/[0.04]"
      style={{ width: w, height: Math.round(w * 1.4) }}
    >
      {src && (
        <Image
          src={src}
          alt=""
          fill
          sizes={`${w}px`}
          className="object-cover"
        />
      )}
    </span>
  );
}

export function Panel({
  title,
  desc,
  action,
  children,
}: {
  title: string;
  desc?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="glass rounded-2xl p-5">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-bold text-white">
            {title}
          </h2>
          {desc && <p className="mt-1 text-sm text-mist/55">{desc}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Horizontal bars for "top N" lists. */
export function Bars({
  rows,
}: {
  rows: {
    key: string | number;
    label: React.ReactNode;
    value: number;
    href?: string;
    cover?: string | null;
  }[];
}) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return <p className="text-sm text-mist/50">No data yet.</p>;
  return (
    <ol className="space-y-2">
      {rows.map((r) => (
        <li key={r.key} className="flex items-center gap-3">
          <Cover src={r.cover} w={24} />
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-3 text-sm">
              {r.href ? (
                <Link
                  href={r.href}
                  className="truncate text-white/85 hover:text-jade"
                >
                  {r.label}
                </Link>
              ) : (
                <span className="truncate text-white/85">{r.label}</span>
              )}
              <span className="shrink-0 tabular-nums text-mist/60">
                {r.value}
              </span>
            </div>
            <div className="mt-1 h-1.5 rounded-full bg-white/[0.05]">
              <div
                className="h-full rounded-full bg-jade/70"
                style={{ width: `${(r.value / max) * 100}%` }}
              />
            </div>
          </div>
        </li>
      ))}
    </ol>
  );
}

export const STATUS = {
  ok: { tone: "jade", label: "Working" },
  unavailable: { tone: "red", label: "Broken" },
  unknown: { tone: "gold", label: "Can't verify" },
} as const;

/** Shown instead of a crash when the database isn't set up for the admin panel yet. */
export function SetupNote({ error }: { error: unknown }) {
  const msg = error instanceof Error ? error.message : String(error);
  return (
    <p className="rounded-xl border border-gold/30 bg-gold/10 p-3 text-sm text-gold">
      {msg}
    </p>
  );
}

/** "← Previous · Page 2 of 9 · Next →" for a list split into pages. `href(n)` gives page n's address. */
export function Pager({
  page,
  pages,
  href,
}: {
  page: number;
  pages: number;
  href: (page: number) => string;
}) {
  if (pages <= 1) return null;
  return (
    <nav aria-label="Pages" className="mt-4 flex items-center gap-3 text-xs text-mist/60">
      {page > 1 && (
        <Link href={href(page - 1)} className="hover:text-jade">
          ← Previous
        </Link>
      )}
      <span>
        Page {page} of {pages}
      </span>
      {page < pages && (
        <Link href={href(page + 1)} className="hover:text-jade">
          Next →
        </Link>
      )}
    </nav>
  );
}

/** The page number asked for in the address, kept between 1 and `pages`. */
export const pageParam = (v: unknown, pages = Infinity) =>
  Math.min(Math.max(1, pages), Math.max(1, Math.floor(Number(Array.isArray(v) ? v[0] : v)) || 1));
