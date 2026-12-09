"use client";

import { Avatar } from "./Avatar";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { signOut } from "@/app/account-actions";

type Props = {
  name: string | null;
  email: string | null;
  /** Pictures to try in order (chosen character, account photo, default character). */
  avatars: (string | null)[];
  /** Name of the chosen donghua character, if the avatar is one. */
  character: string | null;
};

const ITEMS = [
  { href: "/me", label: "My List", glyph: "藏" },
  { href: "/me#history", label: "History", glyph: "史" },
  { href: "/me/profile", label: "Profile & avatar", glyph: "像" },
  { href: "/me/profile#data", label: "Export / import data", glyph: "卷" },
];

function Initial({ text }: { text: string }) {
  return (
    <span className="font-display text-lg font-bold text-gold">{text}</span>
  );
}

export function AccountMenu({ name, email, avatars, character }: Props) {
  // "hover" = opened by a mouse resting on it (closes when the mouse leaves);
  // "click" = opened by click, tap or keyboard (stays until dismissed).
  const [open, setOpenState] = useState<false | "hover" | "click">(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelClose = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = null;
  };
  const setOpen = (v: false | "hover" | "click") => {
    cancelClose();
    setOpenState(v);
  };
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const initial = (name ?? email ?? "?").trim().charAt(0).toUpperCase();

  useEffect(() => {
    if (!open) return;
    const items = () => [
      ...(rootRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ??
        []),
    ];
    // Only move focus into the menu when it was opened on purpose, not when the mouse passes over.
    if (open === "click") items()[0]?.focus();

    const onPointer = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpenState(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpenState(false);
        buttonRef.current?.focus();
        return;
      }
      if (
        e.key === "ArrowDown" ||
        e.key === "ArrowUp" ||
        e.key === "Home" ||
        e.key === "End"
      ) {
        e.preventDefault();
        const list = items();
        const i = list.indexOf(document.activeElement as HTMLElement);
        const next =
          e.key === "Home"
            ? 0
            : e.key === "End"
              ? list.length - 1
              : (i + (e.key === "ArrowDown" ? 1 : -1) + list.length) %
                list.length;
        list[next]?.focus();
      }
      if (e.key === "Tab") setOpenState(false);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  useEffect(() => cancelClose, []);

  // Mouse only: touch and pen keep the tap-to-open behaviour.
  const onEnter = (e: React.PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    cancelClose();
    setOpenState((o) => o || "hover");
  };
  const onLeave = (e: React.PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    cancelClose();
    // short grace period so a slightly wobbly path to the menu doesn't close it
    closeTimer.current = setTimeout(
      () => setOpenState((o) => (o === "hover" ? false : o)),
      220,
    );
  };

  return (
    <div
      ref={rootRef}
      className="relative"
      onPointerEnter={onEnter}
      onPointerLeave={onLeave}
    >
      <button
        ref={buttonRef}
        onClick={() => setOpen(open === "click" ? false : "click")}
        aria-haspopup="menu"
        aria-expanded={Boolean(open)}
        aria-controls={menuId}
        aria-label="Account menu"
        title={email ?? "Account"}
        className={`relative grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-xl border bg-gold/15 transition ${
          open
            ? "border-jade shadow-[0_0_0_3px_rgba(95,212,180,0.2)]"
            : "border-gold/40 hover:border-gold"
        }`}
      >
        <Avatar
          sources={avatars}
          fallback={<Initial text={initial} />}
          size={40}
        />
      </button>

      {/* invisible bridge over the gap, so moving the mouse down to the menu doesn't count as leaving */}
      {open && (
        <div aria-hidden className="absolute right-0 top-full h-3 w-[270px]" />
      )}
      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label="Account"
          // Nested backdrop-filter can't blur through the header's own glass, so this panel is near-solid ink.
          className="absolute right-0 top-[calc(100%+12px)] z-50 w-[270px] origin-top-right animate-[menu-in_140ms_ease-out] overflow-hidden rounded-2xl border border-white/10 bg-[#0c1016]/97 shadow-[0_24px_60px_-12px_rgba(0,0,0,0.8)]"
        >
          {/* who */}
          <div className="relative flex items-center gap-3 border-b border-white/10 p-4">
            <span className="pointer-events-none absolute -right-1 -top-2 font-brush text-6xl text-white/[0.04]">
              云
            </span>
            <span className="cut-corner-sm relative grid h-12 w-12 shrink-0 place-items-center overflow-hidden border border-gold/40 bg-gold/10">
              <Avatar
                sources={avatars}
                fallback={<Initial text={initial} />}
                size={48}
              />
            </span>
            <span className="min-w-0">
              <span className="block truncate font-display text-lg font-bold leading-tight text-white">
                {name ?? "My account"}
              </span>
              {email && (
                <span className="block truncate text-xs text-mist/50">
                  {email}
                </span>
              )}
              {character && (
                <span className="block truncate text-[11px] text-jade">
                  as {character}
                </span>
              )}
            </span>
          </div>

          {/* where */}
          <div className="p-1.5">
            {ITEMS.map((it) => (
              <Link
                key={it.href}
                href={it.href}
                role="menuitem"
                onClick={() => setOpen(false)}
                className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-mist/85 outline-none transition hover:bg-white/[0.06] hover:text-white focus-visible:bg-white/[0.08] focus-visible:text-white"
              >
                <span className="grid h-7 w-7 place-items-center rounded-lg bg-white/[0.05] font-brush text-[15px] text-gold">
                  {it.glyph}
                </span>
                {it.label}
              </Link>
            ))}
          </div>

          <form action={signOut} className="border-t border-white/10 p-1.5">
            <button
              role="menuitem"
              className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm text-mist/70 outline-none transition hover:bg-cinnabar/15 hover:text-cinnabar focus-visible:bg-cinnabar/15 focus-visible:text-cinnabar"
            >
              <span className="grid h-7 w-7 place-items-center rounded-lg bg-white/[0.05] font-brush text-[15px] text-cinnabar">
                出
              </span>
              Sign out
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
