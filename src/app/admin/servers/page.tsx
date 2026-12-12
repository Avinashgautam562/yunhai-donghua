import Link from "next/link";
import Form from "next/form";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import {
  adminDataEnabled,
  checkSources,
  countRows,
  pageNames,
  relative,
  slimSources,
} from "@/lib/admin-data";
import { readLastRecheck } from "@/lib/importer/state";
import { adminDb, type SourceRow } from "@/lib/sources";
import { PROVIDERS, PROVIDER_META, isProvider } from "@/lib/providers/meta";
import {
  deleteSource,
  recheckLinks,
  switchOffBroken,
  toggleSource,
} from "../actions";
import { inputCls } from "../forms";
import { Cover, Pager, pageParam, Panel, Pill, SetupNote, Stat, STATUS } from "../ui";

export const metadata = { title: "Servers · Admin", robots: { index: false } };

const STATES = {
  all: "All",
  on: "Switched on",
  off: "Switched off",
  rechecked: "Switched off by the re-check",
} as const;
type State = keyof typeof STATES;
const PER_PAGE = 50;

export default function ServersPage(props: PageProps<"/admin/servers">) {
  return (
    <main className="mx-auto mt-8 max-w-[1100px] px-3 sm:px-6">
      <Suspense fallback={<p className="text-mist/50">Loading servers…</p>}>
        <Servers searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}

/**
 * One page of servers at a time, filtered and counted by the database. Only the servers on screen get a live
 * link check; the daily re-check (YouTube's API, every server) is what switches broken ones off.
 */
async function Servers({
  searchParams,
}: {
  searchParams: PageProps<"/admin/servers">["searchParams"];
}) {
  await requireAdmin();
  if (!adminDataEnabled)
    return (
      <p className="text-gold">Add SUPABASE_SECRET_KEY to .env.local first.</p>
    );
  const sp = await searchParams;
  const one = (k: string) =>
    typeof sp[k] === "string" ? (sp[k] as string) : "";
  const state: State = one("state") in STATES ? (one("state") as State) : "all";
  const provider = isProvider(one("provider")) ? one("provider") : "";
  const show = Number(one("show")) || 0;
  const askedPage = pageParam(sp.page);

  const db = adminDb();
  let q = db.from("episode_sources").select("*", { count: "exact" });
  if (show) q = q.eq("media_id", show);
  if (provider) q = q.eq("provider", provider);
  if (state === "on") q = q.eq("is_active", true);
  if (state === "off") q = q.eq("is_active", false);
  if (state === "rechecked") q = q.not("off_reason", "is", null);
  q = show
    ? q.order("episode", { ascending: false }).order("sort_order")
    : q.order("created_at", { ascending: false }).order("id");
  const from = (askedPage - 1) * PER_PAGE;

  const [list, on, off, rechecked, slim, last] = await Promise.all([
    q.range(from, from + PER_PAGE - 1),
    countRows("episode_sources", (x) => x.eq("is_active", true)),
    countRows("episode_sources", (x) => x.eq("is_active", false)),
    countRows("episode_sources", (x) => x.not("off_reason", "is", null)),
    slimSources(),
    readLastRecheck().catch(() => null),
  ]);
  if (list.error) return <SetupNote error={list.error.message} />;
  const total = list.count ?? 0;
  const pages = Math.max(1, Math.ceil(total / PER_PAGE));
  const page = Math.min(askedPage, pages);
  if (page < askedPage) {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries(sp)) if (typeof v === "string" && k !== "page") u.set(k, v);
    if (page > 1) u.set("page", String(page));
    redirect(`/admin/servers${u.size ? `?${u}` : ""}`);
  }
  const rows = await checkSources((list.data ?? []) as SourceRow[]);
  const pageIds = [...new Set(slim.map((r) => r.media_id))];
  const names = await pageNames(pageIds);
  const name = (id: number) => names.get(id)?.name ?? `#${id}`;
  const broken = rows.filter((r) => r.is_active && r.status === "unavailable");
  const showOptions = pageIds.sort((a, b) => name(a).localeCompare(name(b)));
  const href = (n: number) => {
    const u = new URLSearchParams();
    if (show) u.set("show", String(show));
    if (provider) u.set("provider", provider);
    if (state !== "all") u.set("state", state);
    if (n > 1) u.set("page", String(n));
    const qs = u.toString();
    return `/admin/servers${qs ? `?${qs}` : ""}`;
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Switched on" value={on} href="/admin/servers?state=on" />
        <Stat label="Switched off" value={off} href="/admin/servers?state=off" />
        <Stat
          label="Off by the re-check"
          value={
            <span className={rechecked ? "text-cinnabar" : undefined}>
              {rechecked}
            </span>
          }
          note="Video gone, private or blocked"
          href="/admin/servers?state=rechecked"
        />
        <Stat
          label="Last re-check"
          value={last ? relative(last.at) : "never"}
          note={
            last
              ? `${last.checked} servers looked up · ${last.switchedOff.length} switched off`
              : "Runs daily after the import"
          }
          href="/admin/import#recheck"
        />
      </div>

      <Panel
        title="All episode servers"
        desc="Newest first, 50 per page. The servers on this page get a live link check (remembered for an hour); every server is looked up by the daily re-check."
        action={
          <div className="flex flex-wrap gap-2">
            <form action={recheckLinks}>
              <button className="rounded-lg border border-jade/40 px-3 py-1.5 text-xs font-bold text-jade hover:bg-jade hover:text-ink">
                Re-check this page&apos;s links
              </button>
            </form>
            {broken.length > 0 && (
              <form action={switchOffBroken}>
                {broken.map((r) => (
                  <input key={r.id} type="hidden" name="source" value={r.id} />
                ))}
                <button className="rounded-lg bg-cinnabar px-3 py-1.5 text-xs font-bold text-white hover:brightness-110">
                  Switch off {broken.length} broken on this page
                </button>
              </form>
            )}
          </div>
        }
      >
        <Form
          action="/admin/servers"
          className="mb-4 grid gap-2 sm:grid-cols-[1fr_180px_180px_auto]"
        >
          <select name="show" defaultValue={show || ""} className={inputCls}>
            <option value="">All shows</option>
            {showOptions.map((id) => (
              <option key={id} value={id}>
                {name(id)}
              </option>
            ))}
          </select>
          <select name="provider" defaultValue={provider} className={inputCls}>
            <option value="">All providers</option>
            {PROVIDERS.map((p) => (
              <option key={p} value={p}>
                {PROVIDER_META[p].name}
              </option>
            ))}
          </select>
          <select name="state" defaultValue={state} className={inputCls}>
            {Object.entries(STATES).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <button className="cut-corner-sm bg-jade px-4 py-2 text-sm font-bold text-ink">
            Filter
          </button>
        </Form>

        <p className="mb-2 text-xs text-mist/50">
          {total.toLocaleString("en-GB")} {total === 1 ? "server" : "servers"}
          {total > PER_PAGE
            ? ` · ${(page - 1) * PER_PAGE + 1}–${Math.min(page * PER_PAGE, total)} shown`
            : ""}
        </p>
        {rows.length ? (
          <ul className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.06]">
            {rows.map((r) => {
              const st = STATUS[r.status];
              return (
                <li
                  key={r.id}
                  className={`flex flex-wrap items-center gap-3 p-3 ${r.is_active ? "" : "opacity-60"}`}
                >
                  <Cover src={names.get(r.media_id)?.cover} w={28} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm text-white/90">
                      <Link
                        href={`/admin/show/${r.media_id}#servers`}
                        className="font-semibold hover:text-jade"
                      >
                        {name(r.media_id)}
                      </Link>{" "}
                      <span className="text-mist/60">· Ep {r.episode}</span>
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-mist/55">
                      <Pill>{PROVIDER_META[r.provider].name}</Pill>
                      <Pill tone={st.tone}>{st.label}</Pill>
                      {!r.is_active && <Pill tone="red">Off</Pill>}
                      {r.is_default && <Pill tone="jade">Default</Pill>}
                      <span>
                        {[r.label, r.language, r.quality]
                          .filter(Boolean)
                          .join(" · ")}
                        {r.uploader ? ` · by ${r.uploader}` : ""} · added{" "}
                        {relative(r.created_at)}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 text-xs">
                    <a
                      href={r.embed_url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-jade hover:text-white"
                    >
                      Check ↗
                    </a>
                    <form action={toggleSource}>
                      <input type="hidden" name="source" value={r.id} />
                      <input
                        type="hidden"
                        name="on"
                        value={r.is_active ? "0" : "1"}
                      />
                      <button className="text-mist/70 hover:text-white">
                        {r.is_active ? "Switch off" : "Switch on"}
                      </button>
                    </form>
                    <form action={deleteSource}>
                      <input type="hidden" name="source" value={r.id} />
                      <button className="text-cinnabar hover:text-white">
                        Remove
                      </button>
                    </form>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-mist/50">
            {on + off
              ? "No servers match these filters."
              : "No servers yet. Add them from a show's page."}
          </p>
        )}
        <Pager page={page} pages={pages} href={href} />
      </Panel>
    </div>
  );
}
