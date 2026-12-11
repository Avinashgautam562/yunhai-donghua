"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useId, useRef, useState } from "react";

type Suggestion = { id: number; href?: string; title: string; sub: string; cover: string | null; onYunhai: boolean };

/** The search box: suggestions while typing, a search button, and it shows the current search on /search. */
export function SearchBox({ defaultValue }: { defaultValue?: string }) {
  return (
    <Suspense fallback={<SearchField initial={defaultValue ?? ""} />}>
      <SyncedSearch defaultValue={defaultValue} />
    </Suspense>
  );
}

function SyncedSearch({ defaultValue }: { defaultValue?: string }) {
  const pathname = usePathname();
  const params = useSearchParams();
  const fromUrl = defaultValue ?? (pathname === "/search" ? (params.get("q") ?? "") : "");
  // a new search (or leaving /search) resets the box to match the page
  return <SearchField key={`${pathname}?${fromUrl}`} initial={fromUrl} />;
}

function SearchField({ initial }: { initial: string }) {
  const router = useRouter();
  const listId = useId();
  const boxRef = useRef<HTMLFormElement>(null);
  const [value, setValue] = useState(initial);
  const [items, setItems] = useState<Suggestion[]>([]);
  const [forQuery, setForQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const q = value.trim();

  // fetch suggestions a moment after typing stops
  useEffect(() => {
    if (q.length < 2) return;
    const ctl = new AbortController();
    const t = setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(q)}`, { signal: ctl.signal })
        .then((r) => r.json())
        .then((d: { results?: Suggestion[] }) => {
          setItems(d.results ?? []);
          setForQuery(q);
          setActive(-1);
        })
        .catch(() => {});
    }, 250);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [q]);

  // close when clicking anywhere else
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  const shown = open && q.length >= 2 && forQuery === q ? items : [];
  const showPanel = open && q.length >= 2 && forQuery === q;

  function go(href: string) {
    setOpen(false);
    (document.activeElement as HTMLElement | null)?.blur();
    router.push(href);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (active >= 0 && shown[active]) return go(shown[active].href ?? `/anime/${shown[active].id}`);
    go(q ? `/search?q=${encodeURIComponent(q)}` : "/search");
  }

  function onKey(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      setOpen(false);
      return;
    }
    if (!shown.length || (e.key !== "ArrowDown" && e.key !== "ArrowUp")) return;
    e.preventDefault();
    setOpen(true);
    setActive((i) =>
      e.key === "ArrowDown" ? (i + 1) % shown.length : (i <= 0 ? shown.length : i) - 1,
    );
  }

  return (
    <form ref={boxRef} onSubmit={submit} role="search" className="relative">
      <input
        name="q"
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKey}
        placeholder="Search donghua…"
        aria-label="Search donghua"
        autoComplete="off"
        enterKeyHint="search"
        role="combobox"
        aria-expanded={showPanel}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
        className="w-full rounded-xl border border-white/10 bg-black/30 py-2 pl-9 pr-10 text-sm text-white placeholder:text-mist/40 outline-none transition focus:border-jade/60 focus:bg-black/40"
      />
      <svg
        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-mist/50"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        aria-hidden
      >
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" />
      </svg>
      <button
        type="submit"
        aria-label="Search"
        className="absolute right-1 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-lg text-mist/60 transition hover:bg-jade/15 hover:text-jade"
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden>
          <path d="M5 12h14M13 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      {showPanel && (
        <div className="absolute left-0 right-0 top-full z-50 bg-ink/95 mt-2 overflow-hidden rounded-2xl border border-white/10 shadow-2xl sm:min-w-[340px]">
          <ul id={listId} role="listbox" aria-label="Suggestions">
            {shown.map((s, i) => (
              <li key={s.id} id={`${listId}-${i}`} role="option" aria-selected={i === active}>
                <Link
                  href={s.href ?? `/anime/${s.id}`}
                  onClick={() => setOpen(false)}
                  onMouseEnter={() => setActive(i)}
                  className={`flex items-center gap-3 px-3 py-2 transition ${i === active ? "bg-white/[0.08]" : ""}`}
                >
                  {s.cover ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={s.cover} alt={`${s.title} poster`} className="h-12 w-8 shrink-0 rounded object-cover" />
                  ) : (
                    <span className="h-12 w-8 shrink-0 rounded bg-white/5" />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-white">{s.title}</span>
                    <span className="block truncate text-xs text-mist/50">{s.sub}</span>
                  </span>
                  {s.onYunhai && (
                    <span className="shrink-0 rounded-md border border-jade/40 px-1.5 py-0.5 text-[10px] font-semibold text-jade">
                      ▶ Watch
                    </span>
                  )}
                </Link>
              </li>
            ))}
          </ul>
          {!shown.length && <p className="px-4 py-3 text-sm text-mist/55">No quick matches.</p>}
          <button
            type="button"
            data-close-menu
            onClick={() => go(`/search?q=${encodeURIComponent(q)}`)}
            className="block w-full border-t border-white/[0.07] px-4 py-2.5 text-left text-sm text-jade transition hover:bg-white/[0.05]"
          >
            See all results for “{q}” →
          </button>
        </div>
      )}
    </form>
  );
}
