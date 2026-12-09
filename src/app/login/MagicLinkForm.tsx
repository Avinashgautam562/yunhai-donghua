"use client";

import { useActionState } from "react";
import { sendMagicLink } from "../account-actions";

export function MagicLinkForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState(sendMagicLink, null);
  if (state?.ok) {
    return (
      <div className="rounded-xl border border-jade/30 bg-jade/10 p-4 text-sm text-jade">
        <p className="font-semibold">{state.ok}</p>
        <p className="mt-1 text-jade/70">
          Open it on this device. You can close this tab.
        </p>
      </div>
    );
  }
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="next" value={next} />
      <label className="block space-y-1.5">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-mist/60">
          Email
        </span>
        <input
          name="email"
          type="email"
          required
          autoComplete="email"
          placeholder="you@example.com"
          className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-sm text-white outline-none placeholder:text-mist/35 focus:border-jade/60"
        />
      </label>
      <button
        disabled={pending}
        className="cut-corner-sm w-full bg-jade py-3 text-sm font-bold text-ink transition hover:bg-white disabled:opacity-50"
      >
        {pending ? "Sending…" : "Email me a sign-in link"}
      </button>
      {state?.error && <p className="text-sm text-cinnabar">{state.error}</p>}
    </form>
  );
}
