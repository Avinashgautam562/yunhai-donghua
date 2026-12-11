"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** The Supabase session cookie ("sb-<project>-auth-token", maybe split into .0/.1 chunks). */
const hasSession = () =>
  document.cookie.split(";").some((c) => /^\s*sb-[^=]+-auth-token(\.\d+)?=/.test(c));

/**
 * Keeps the server-rendered header in step when the session changes elsewhere (signing in or out in another tab,
 * or the session ending): when the session cookie appears or disappears, the page re-renders on the server.
 * It only reacts to changes, never on load, so it can't loop.
 */
export function AuthSync() {
  const router = useRouter();
  useEffect(() => {
    let last = hasSession();
    const check = () => {
      const now = hasSession();
      if (now !== last) {
        last = now;
        router.refresh();
      }
    };
    const store = (window as { cookieStore?: EventTarget }).cookieStore;
    store?.addEventListener("change", check);
    // browsers without cookieStore: check when the tab comes back into view
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    return () => {
      store?.removeEventListener("change", check);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
    };
  }, [router]);
  return null;
}
