import Link from "next/link";
import Form from "next/form";
import { Suspense } from "react";
import { requireAdmin, adminEmails } from "@/lib/auth";
import {
  adminDataEnabled,
  daysAgo,
  listUsers,
  ownersOf,
  relative,
  shortDate,
} from "@/lib/admin-data";
import { inputCls } from "../forms";
import { Pager, pageParam, Panel, Pill, SetupNote, Stat } from "../ui";

export const metadata = { title: "Users · Admin", robots: { index: false } };

export default function UsersPage(props: PageProps<"/admin/users">) {
  return (
    <main className="mx-auto mt-8 max-w-[1100px] px-3 sm:px-6">
      <Suspense fallback={<p className="text-mist/50">Loading…</p>}>
        <Users searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}

const PER_PAGE = 50;

const SORTS = {
  new: "Newest",
  active: "Last signed in",
  list: "Biggest list",
} as const;

async function Users({
  searchParams,
}: {
  searchParams: PageProps<"/admin/users">["searchParams"];
}) {
  await requireAdmin();
  if (!adminDataEnabled)
    return (
      <p className="text-gold">Add SUPABASE_SECRET_KEY to .env.local first.</p>
    );
  const sp = await searchParams;
  const q =
    typeof sp.q === "string" ? sp.q.trim().toLowerCase().slice(0, 80) : "";
  const sort =
    typeof sp.sort === "string" && sp.sort in SORTS
      ? (sp.sort as keyof typeof SORTS)
      : "new";

  let data;
  try {
    data = await Promise.all([listUsers(), ownersOf("bookmarks"), ownersOf("watch_history")]);
  } catch (e) {
    return <SetupNote error={e} />;
  }
  const [users, bookmarks, history] = data;
  const count = (rows: { user_id: string }[]) =>
    rows.reduce<Record<string, number>>(
      (acc, r) => ((acc[r.user_id] = (acc[r.user_id] ?? 0) + 1), acc),
      {},
    );
  const nB = count(bookmarks);
  const nH = count(history);
  const admins = adminEmails();

  const shown = users
    .filter(
      (u) =>
        !q ||
        u.email?.toLowerCase().includes(q) ||
        u.name?.toLowerCase().includes(q),
    )
    .sort((a, b) =>
      sort === "active"
        ? (b.lastSignInAt ?? "").localeCompare(a.lastSignInAt ?? "")
        : sort === "list"
          ? (nB[b.id] ?? 0) +
            (nH[b.id] ?? 0) -
            ((nB[a.id] ?? 0) + (nH[a.id] ?? 0))
          : b.createdAt.localeCompare(a.createdAt),
    );
  const pages = Math.max(1, Math.ceil(shown.length / PER_PAGE));
  const page = pageParam(sp.page, pages);
  const onPage = shown.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  const href = (n: number) => {
    const u = new URLSearchParams();
    if (q) u.set("q", q);
    if (sort !== "new") u.set("sort", sort);
    if (n > 1) u.set("page", String(n));
    const qs = u.toString();
    return `/admin/users${qs ? `?${qs}` : ""}`;
  };

  return (
    <div className="space-y-6">
      {sp.deleted === "1" && (
        <p className="rounded-xl border border-jade/30 bg-jade/10 p-3 text-sm text-jade">
          Account deleted, with its list and history.
        </p>
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Users" value={users.length} />
        <Stat
          label="New this week"
          value={users.filter((u) => daysAgo(u.createdAt) <= 7).length}
        />
        <Stat
          label="Signed in this week"
          value={users.filter((u) => daysAgo(u.lastSignInAt) <= 7).length}
        />
        <Stat label="Blocked" value={users.filter((u) => u.blocked).length} />
      </div>

      <Panel
        title="Accounts"
        desc="People who signed in with Google or an email link. Open one to see their list or block it."
      >
        <Form
          action="/admin/users"
          className="mb-4 grid gap-2 sm:grid-cols-[1fr_180px_auto]"
        >
          <input
            name="q"
            defaultValue={q}
            placeholder="Search by email or name"
            className={inputCls}
          />
          <select name="sort" defaultValue={sort} className={inputCls}>
            {Object.entries(SORTS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <button className="cut-corner-sm bg-jade px-4 py-2 text-sm font-bold text-ink">
            Search
          </button>
        </Form>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="text-[11px] uppercase tracking-[0.14em] text-mist/45">
              <tr className="border-b border-white/[0.06]">
                <th className="py-2 pr-3 font-semibold">Account</th>
                <th className="py-2 pr-3 font-semibold">Signs in with</th>
                <th className="py-2 pr-3 font-semibold">Joined</th>
                <th className="py-2 pr-3 font-semibold">Last sign-in</th>
                <th className="py-2 pr-3 text-right font-semibold">List</th>
                <th className="py-2 text-right font-semibold">History</th>
              </tr>
            </thead>
            <tbody>
              {onPage.map((u) => (
                <tr
                  key={u.id}
                  className="border-b border-white/[0.04] hover:bg-white/[0.02]"
                >
                  <td className="py-2.5 pr-3">
                    <Link href={`/admin/users/${u.id}`} className="group block">
                      <span className="flex items-center gap-2">
                        <span className="font-semibold text-white/90 group-hover:text-jade">
                          {u.name ?? u.email ?? "No email"}
                        </span>
                        {u.email && admins.includes(u.email.toLowerCase()) && (
                          <Pill tone="red">Admin</Pill>
                        )}
                        {u.blocked && <Pill tone="red">Blocked</Pill>}
                      </span>
                      {u.name && (
                        <span className="text-xs text-mist/50">{u.email}</span>
                      )}
                    </Link>
                  </td>
                  <td className="py-2.5 pr-3 capitalize text-mist/70">
                    {u.provider}
                  </td>
                  <td className="py-2.5 pr-3 text-mist/70">
                    {shortDate(u.createdAt)}
                  </td>
                  <td className="py-2.5 pr-3 text-mist/70">
                    {relative(u.lastSignInAt)}
                  </td>
                  <td className="py-2.5 pr-3 text-right tabular-nums text-mist/80">
                    {nB[u.id] ?? 0}
                  </td>
                  <td className="py-2.5 text-right tabular-nums text-mist/80">
                    {nH[u.id] ?? 0}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!shown.length && (
            <p className="mt-3 text-sm text-mist/50">
              {q ? "No accounts match." : "No accounts yet."}
            </p>
          )}
        </div>
        <Pager page={page} pages={pages} href={href} />
      </Panel>
    </div>
  );
}
