"use client";

import Link from "next/link";
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

const noop = () => () => {};

type NavItem = { href: string; label: string; glyph: string };

export function MobileMenu({
  items,
  search,
}: {
  items: NavItem[];
  search: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  // The header uses backdrop-filter, which would trap a fixed overlay inside it, so render into <body>.
  const mounted = useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panelRef.current?.querySelector<HTMLElement>("input, a")?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
      // keep Tab inside the panel
      if (e.key === "Tab" && panelRef.current) {
        const els =
          panelRef.current.querySelectorAll<HTMLElement>("a, button, input");
        const first = els[0];
        const last = els[els.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    // close after a search is submitted or a search suggestion is picked
    const onSubmit = () => setOpen(false);
    const onClick = (e: MouseEvent) => {
      if ((e.target as Element | null)?.closest?.("a, [data-close-menu]")) setOpen(false);
    };
    const panel = panelRef.current;
    const button = buttonRef.current;
    document.addEventListener("keydown", onKey);
    panel?.addEventListener("submit", onSubmit);
    panel?.addEventListener("click", onClick);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", onKey);
      panel?.removeEventListener("submit", onSubmit);
      panel?.removeEventListener("click", onClick);
      button?.focus();
    };
  }, [open]);

  return (
    <>
      <button
        ref={buttonRef}
        onClick={() => setOpen(true)}
        aria-label="Open menu"
        aria-expanded={open}
        aria-controls="mobile-menu"
        className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/10 bg-white/[0.04] text-mist transition hover:bg-white/10 lg:hidden"
      >
        <svg
          viewBox="0 0 24 24"
          className="h-5 w-5"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          aria-hidden
        >
          <path d="M4 7h16M4 12h10M4 17h16" />
        </svg>
      </button>

      {mounted &&
        createPortal(
          <div
            className={`fixed inset-0 z-50 lg:hidden ${open ? "" : "pointer-events-none"}`}
            aria-hidden={!open}
          >
            {/* backdrop */}
            <div
              onClick={() => setOpen(false)}
              className={`absolute inset-0 bg-ink/60 backdrop-blur-sm transition-opacity duration-300 ${open ? "opacity-100" : "opacity-0"}`}
            />

            <div
              id="mobile-menu"
              ref={panelRef}
              role="dialog"
              aria-modal="true"
              aria-label="Menu"
              inert={!open}
              className={`glass-strong absolute inset-y-3 right-3 flex w-[min(340px,calc(100vw-24px))] flex-col overflow-hidden rounded-3xl transition duration-300 ease-out ${
                open
                  ? "translate-x-0 opacity-100"
                  : "translate-x-[110%] opacity-0"
              }`}
            >
              <div className="flex items-center justify-between border-b border-white/[0.07] px-5 py-4">
                <span className="font-display text-lg font-bold tracking-[0.2em] text-white">
                  MENU
                </span>
                <button
                  onClick={() => setOpen(false)}
                  aria-label="Close menu"
                  className="grid h-9 w-9 place-items-center rounded-xl border border-white/10 text-mist transition hover:bg-white/10"
                >
                  <svg
                    viewBox="0 0 24 24"
                    className="h-4 w-4"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    aria-hidden
                  >
                    <path d="M6 6l12 12M18 6 6 18" />
                  </svg>
                </button>
              </div>

              <div className="px-5 pt-5">{search}</div>

              <nav className="flex-1 overflow-y-auto px-3 py-4">
                <ul className="space-y-1">
                  {items.map((n, i) => (
                    <li
                      key={n.href}
                      style={{
                        transitionDelay: open ? `${80 + i * 40}ms` : "0ms",
                      }}
                      className={`transition duration-300 ${open ? "translate-x-0 opacity-100" : "translate-x-4 opacity-0"}`}
                    >
                      <Link
                        href={n.href}
                        onClick={() => setOpen(false)}
                        className="group flex items-center gap-4 rounded-2xl px-3 py-3 transition hover:bg-white/[0.06]"
                      >
                        <span className="grid h-9 w-9 place-items-center rounded-lg border border-white/10 bg-black/25 font-brush text-lg text-gold/90 transition group-hover:border-cinnabar group-hover:bg-cinnabar group-hover:text-white">
                          {n.glyph}
                        </span>
                        <span className="text-[15px] font-semibold text-white/90">
                          {n.label}
                        </span>
                        <span className="ml-auto text-mist/30 transition group-hover:translate-x-1 group-hover:text-jade">
                          →
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </nav>

              <div className="relative border-t border-white/[0.07] px-5 py-5">
                <p className="vertical absolute bottom-4 right-5 font-brush text-2xl text-white/10">
                  云海
                </p>
                <p className="max-w-[220px] text-xs leading-relaxed text-mist/45">
                  Airing times from AniList. Episodes play from official
                  channels only.
                </p>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
