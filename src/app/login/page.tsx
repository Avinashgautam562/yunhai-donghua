import { redirect } from "next/navigation";
import { Suspense } from "react";
import {
  accountsEnabled,
  getAuthProviders,
  getViewer,
} from "@/lib/supabase/server";
import { safeNext } from "@/lib/next-path";
import { SignInOptions } from "@/components/SignInOptions";

export const metadata = { title: "Sign in", robots: { index: false } };

const ERRORS: Record<string, string> = {
  link: "That sign-in link has expired or was already used. Request a new one.",
  google:
    "Google sign-in isn't available right now. Use the email link instead.",
};

export default function LoginPage(props: PageProps<"/login">) {
  return (
    <main className="mx-auto mt-16 max-w-md px-4">
      <div className="glass relative overflow-hidden rounded-3xl p-7">
        <p className="vertical pointer-events-none absolute -right-1 top-4 font-brush text-6xl text-white/[0.05]">
          入门
        </p>
        <span className="seal h-12 w-12 text-2xl">入</span>
        <h1 className="mt-4 font-display text-3xl font-bold text-white">
          Sign in to Yunhai
        </h1>
        <p className="mt-1 text-sm text-mist/55">
          Save shows to your list and pick up where you left off, on any device.
        </p>
        <Suspense fallback={<div className="mt-6 h-40" />}>
          <Body searchParams={props.searchParams} />
        </Suspense>
      </div>
    </main>
  );
}

async function Body({
  searchParams,
}: {
  searchParams: PageProps<"/login">["searchParams"];
}) {
  const sp = await searchParams;
  const next = safeNext(sp.next);
  if (await getViewer()) redirect(next);

  if (!accountsEnabled) {
    return (
      <p className="mt-6 rounded-xl border border-gold/25 bg-gold/[0.06] p-4 text-sm text-gold">
        Accounts aren&apos;t switched on yet. Add the Supabase keys to
        .env.local and restart the site.
      </p>
    );
  }

  const error = typeof sp.error === "string" ? ERRORS[sp.error] : undefined;
  const providers = await getAuthProviders();
  return (
    <div className="mt-6 space-y-5">
      {error && (
        <p className="rounded-xl border border-cinnabar/30 bg-cinnabar/10 p-3 text-sm text-cinnabar">
          {error}
        </p>
      )}
      <SignInOptions next={next} google={providers.google} />
    </div>
  );
}
