import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { adminEmails, requireAdmin } from "@/lib/auth";
import {
  adminDataEnabled,
  getUser,
  relative,
  shortDate,
  userLists,
} from "@/lib/admin-data";
import { blockUser, unblockUser } from "../../actions";
import { DeleteUserForm } from "../../forms";
import { Cover, Panel, Pill } from "../../ui";

export const metadata = { title: "User · Admin", robots: { index: false } };

export default function UserPage(props: PageProps<"/admin/users/[id]">) {
  return (
    <main className="mx-auto mt-8 max-w-[1000px] px-3 sm:px-6">
      <Suspense fallback={<p className="text-mist/50">Loading…</p>}>
        <UserDetail params={props.params} />
      </Suspense>
    </main>
  );
}

async function UserDetail({
  params,
}: {
  params: PageProps<"/admin/users/[id]">["params"];
}) {
  await requireAdmin();
  if (!adminDataEnabled)
    return (
      <p className="text-gold">Add SUPABASE_SECRET_KEY to .env.local first.</p>
    );
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const user = await getUser(id);
  if (!user) notFound();
  const { bookmarks, history } = await userLists(id);
  const isAdminAccount = Boolean(
    user.email && adminEmails().includes(user.email.toLowerCase()),
  );

  return (
    <div className="space-y-6">
      <Link
        href="/admin/users"
        className="text-xs font-semibold uppercase tracking-wider text-jade hover:text-white"
      >
        ← Users
      </Link>

      <section className="glass rounded-2xl p-5">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-display text-3xl font-bold text-white">
            {user.name ?? user.email}
          </h1>
          {isAdminAccount && <Pill tone="red">Admin</Pill>}
          {user.blocked && <Pill tone="red">Blocked</Pill>}
        </div>
        <dl className="mt-4 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
          {[
            ["Email", user.email ?? "—"],
            ["Signs in with", user.provider],
            ["Joined", shortDate(user.createdAt)],
            ["Last sign-in", relative(user.lastSignInAt)],
            ["Bookmarks", bookmarks.length],
            ["Shows watched", history.length],
          ].map(([k, v]) => (
            <div
              key={k as string}
              className="flex justify-between gap-3 border-b border-white/[0.05] py-1.5"
            >
              <dt className="text-mist/50">{k}</dt>
              <dd className="text-right text-white/85">{v}</dd>
            </div>
          ))}
        </dl>
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        <Panel title="Their list" desc={`${bookmarks.length} bookmarked`}>
          <List
            rows={bookmarks.map((b) => ({
              id: b.media_id,
              title: b.title,
              cover: b.cover,
              note: `added ${relative(b.created_at)}`,
            }))}
          />
        </Panel>
        <Panel title="Their history" desc={`${history.length} shows`}>
          <List
            rows={history.map((h) => ({
              id: h.media_id,
              title: h.title,
              cover: h.cover,
              note: `${h.last_episode ? `ep ${h.last_episode} · ` : ""}${relative(h.updated_at)}`,
            }))}
          />
        </Panel>
      </div>

      {isAdminAccount ? (
        <p className="text-sm text-mist/50">
          This is an admin account, so it can&apos;t be blocked or deleted here.
        </p>
      ) : (
        <Panel title="Account controls">
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="max-w-xl text-sm text-mist/60">
                {user.blocked
                  ? "Blocked: they can't sign in, and their current session stops working within the hour. Their data is kept."
                  : "Blocking stops them signing in (their current session ends within the hour). Their list and history are kept, and you can unblock any time."}
              </p>
              <form action={user.blocked ? unblockUser : blockUser}>
                <input type="hidden" name="user" value={user.id} />
                <button
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                    user.blocked
                      ? "border border-jade/40 text-jade hover:bg-jade hover:text-ink"
                      : "border border-gold/40 text-gold hover:bg-gold hover:text-ink"
                  }`}
                >
                  {user.blocked ? "Unblock account" : "Block account"}
                </button>
              </form>
            </div>
            {user.email && (
              <DeleteUserForm userId={user.id} email={user.email} />
            )}
          </div>
        </Panel>
      )}
    </div>
  );
}

function List({
  rows,
}: {
  rows: { id: number; title: string; cover: string | null; note: string }[];
}) {
  if (!rows.length) return <p className="text-sm text-mist/50">Nothing yet.</p>;
  return (
    <ul className="max-h-[420px] space-y-2 overflow-y-auto pr-1">
      {rows.map((r) => (
        <li key={r.id} className="flex items-center gap-3">
          <Cover src={r.cover} w={24} />
          <span className="min-w-0 flex-1">
            <Link
              href={`/anime/${r.id}`}
              className="block truncate text-sm text-white/85 hover:text-jade"
            >
              {r.title}
            </Link>
            <span className="text-xs text-mist/45">{r.note}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
