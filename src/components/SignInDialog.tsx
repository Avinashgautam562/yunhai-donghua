"use client";

import { useEffect, useRef, useState } from "react";
import { SignInOptions } from "./SignInOptions";

const OPEN_EVENT = "yunhai:open-sign-in";

/** Open the sign-in popup from anywhere on the page. Returns false if no popup is mounted (then follow the link). */
export function openSignIn() {
  return !window.dispatchEvent(new Event(OPEN_EVENT, { cancelable: true }));
}

/**
 * Sign-in popup. A native <dialog> shown with showModal(): it sits in the browser's top layer
 * (above the glass header), traps focus, and closes on Escape.
 */
export function SignInDialog({ google }: { google: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [session, setSession] = useState<{ key: number; next: string } | null>(
    null,
  );

  useEffect(() => {
    const onOpen = (e: Event) => {
      e.preventDefault(); // tells openSignIn() a popup handled it
      const { pathname, search } = window.location;
      // a fresh key resets the email form each time it opens
      setSession((s) => ({
        key: (s?.key ?? 0) + 1,
        next: pathname === "/login" ? "/me" : pathname + search,
      }));
      if (!ref.current?.open) ref.current?.showModal();
    };
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_EVENT, onOpen);
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby="sign-in-title"
      // clicking the dim area outside the card closes it
      onClick={(e) => e.target === e.currentTarget && ref.current?.close()}
      className="m-auto w-[calc(100%-2rem)] max-w-md overflow-visible bg-transparent p-0 text-left backdrop:bg-black/70 backdrop:backdrop-blur-sm open:animate-[dialog-in_180ms_ease-out]"
    >
      <div className="glass-strong relative overflow-hidden rounded-3xl p-7">
        <p className="vertical pointer-events-none absolute -right-1 top-4 font-brush text-6xl text-white/[0.05]">
          入门
        </p>
        <button
          onClick={() => ref.current?.close()}
          aria-label="Close"
          className="absolute right-3 top-3 grid h-9 w-9 place-items-center rounded-xl text-mist/60 transition hover:bg-white/10 hover:text-white"
        >
          ✕
        </button>
        <span className="seal h-12 w-12 text-2xl">入</span>
        <h2
          id="sign-in-title"
          className="mt-4 font-display text-3xl font-bold text-white"
        >
          Sign in to Yunhai
        </h2>
        <p className="mt-1 text-sm text-mist/55">
          Keep your list and history safe, and pick up where you left off on any
          device. Anything you saved as a guest comes with you.
        </p>
        <div className="mt-6">
          {session && (
            <SignInOptions
              key={session.key}
              next={session.next}
              google={google}
              autoFocus
            />
          )}
        </div>
      </div>
    </dialog>
  );
}

/** A "Sign in" link that opens the popup when it can, and falls back to the /login page. */
export function SignInLink({
  next,
  className,
  children,
}: {
  next: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <a
      href={`/login?next=${encodeURIComponent(next)}`}
      className={className}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        if (openSignIn()) e.preventDefault();
      }}
    >
      {children}
    </a>
  );
}
