import { Suspense } from "react";
import { adminAccountProblem } from "@/lib/auth";
import { LoginForm } from "../forms";

export const metadata = { title: "Admin sign in", robots: { index: false } };

export default function LoginPage() {
  return (
    <main className="mx-auto mt-24 max-w-sm px-4">
      <div className="glass rounded-2xl p-6">
        <div className="mb-6 flex items-center gap-3">
          <span className="seal h-10 w-10 text-xl">管</span>
          <div>
            <h1 className="font-display text-2xl font-bold text-white">
              Admin
            </h1>
            <p className="text-xs text-mist/50">Password is in .env.local</p>
          </div>
        </div>
        <Suspense fallback={null}>
          <AccountCheck />
        </Suspense>
        <LoginForm />
      </div>
    </main>
  );
}

/** When ADMIN_EMAILS is set, say up front if this browser's Yunhai account can't be admin. */
async function AccountCheck() {
  const problem = await adminAccountProblem();
  if (!problem) return null;
  return (
    <p className="mb-4 rounded-xl border border-gold/30 bg-gold/10 p-3 text-sm text-gold">
      {problem}
    </p>
  );
}
