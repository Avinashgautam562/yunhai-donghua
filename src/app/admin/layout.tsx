import { Suspense } from "react";
import { isAdmin } from "@/lib/auth";
import { getViewer } from "@/lib/supabase/server";
import { logout } from "./actions";
import { AdminNav } from "./AdminNav";

/** Every admin page: a bar that makes it obvious you're in admin mode, with a one-click exit. */
export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <Suspense fallback={null}>
        <AdminBar />
      </Suspense>
      {children}
    </>
  );
}

async function AdminBar() {
  if (!(await isAdmin())) return null;
  const viewer = await getViewer();
  return (
    <div className="mx-auto mt-4 max-w-[1100px] px-3 sm:px-6">
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-cinnabar/35 bg-cinnabar/10 px-4 py-2.5 text-sm">
        <span className="font-brush text-lg text-cinnabar">管</span>
        <span className="font-semibold text-white">Admin mode</span>
        <span className="text-mist/60">
          {viewer?.email
            ? `· signed in to Yunhai as ${viewer.email}`
            : "· not signed in to a Yunhai account"}{" "}
          · ends after 12 hours or when you sign out
        </span>
        <form action={logout} className="ml-auto">
          <button className="rounded-lg border border-cinnabar/40 px-3 py-1 text-xs font-bold text-cinnabar transition hover:bg-cinnabar hover:text-white">
            Exit admin
          </button>
        </form>
      </div>
      <div className="mt-3">
        <AdminNav />
      </div>
    </div>
  );
}
