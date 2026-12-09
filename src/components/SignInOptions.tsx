"use client";

import { signInWithGoogle } from "@/app/account-actions";
import { MagicLinkForm } from "@/app/login/MagicLinkForm";

/** Google button + email link form. Used by the /login page and the sign-in popup. */
export function SignInOptions({
  next,
  google,
  autoFocus = false,
}: {
  next: string;
  google: boolean;
  autoFocus?: boolean;
}) {
  return (
    <div className="space-y-5">
      {google && (
        <>
          <form action={signInWithGoogle}>
            <input type="hidden" name="next" value={next} />
            <GoogleButton autoFocus={autoFocus} />
          </form>
          <div className="flex items-center gap-3 text-[11px] uppercase tracking-[0.2em] text-mist/35">
            <span className="h-px flex-1 bg-white/10" /> or{" "}
            <span className="h-px flex-1 bg-white/10" />
          </div>
        </>
      )}
      <MagicLinkForm next={next} />
    </div>
  );
}

function GoogleButton({ autoFocus }: { autoFocus: boolean }) {
  return (
    <button
      autoFocus={autoFocus}
      className="flex w-full items-center justify-center gap-3 rounded-xl border border-white/15 bg-white/[0.06] py-3 text-sm font-semibold text-white outline-none transition hover:bg-white/10 focus-visible:border-jade/60"
    >
      <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden>
        <path
          fill="#EA4335"
          d="M12 10.2v3.9h5.5c-.2 1.3-1.6 3.8-5.5 3.8-3.3 0-6-2.7-6-6.1s2.7-6.1 6-6.1c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.2 14.6 2.2 12 2.2 6.6 2.2 2.2 6.6 2.2 12s4.4 9.8 9.8 9.8c5.7 0 9.4-4 9.4-9.6 0-.6-.1-1.1-.2-1.6H12z"
        />
      </svg>
      Continue with Google
    </button>
  );
}
