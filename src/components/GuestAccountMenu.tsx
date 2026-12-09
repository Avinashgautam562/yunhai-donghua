"use client";

import { SignInDialog, SignInLink } from "./SignInDialog";

/** Header slot for visitors who aren't signed in: a Sign in button that opens the sign-in popup. */
export function GuestAccountMenu({
  accounts,
  google,
}: {
  accounts: boolean;
  google: boolean;
}) {
  if (!accounts) return null;
  return (
    <>
      <SignInLink
        next="/me"
        className="shrink-0 rounded-xl border border-gold/40 bg-gold/10 px-3 py-2 text-xs font-bold text-gold transition hover:bg-gold hover:text-ink"
      >
        Sign in
      </SignInLink>
      <SignInDialog google={google} />
    </>
  );
}
