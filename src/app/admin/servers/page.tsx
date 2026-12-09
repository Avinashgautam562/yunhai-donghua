import Link from "next/link";
import Form from "next/form";
import { Suspense } from "react";
import { requireAdmin } from "@/lib/auth";
import { titleOf } from "@/lib/format";
import {
  adminDataEnabled,
  allSources,
  checkSources,
  getMediaMany,
  relative,
} from "@/lib/admin-data";
import { PROVIDERS, PROVIDER_META, isProvider } from "@/lib/providers/meta";
import {
  deleteSource,
  recheckLinks,
  switchOffBroken,
  toggleSource,
} from "../actions";
import { inputCls } from "../forms";
import { Cover, Panel, Pill, Stat, STATUS } from "../ui";

export const metadata = { title: "Servers · Admin", robots: { index: false } };

const STATES = {
  all: "All",
  on: "Switched on",
  off: "Switched off",
  broken: "Broken",
  unknown: "Can't verify",
} as const;
type State = keyof typeof STATES;

export default function ServersPage(props: PageProps<"/admin/servers">) {
  return (
    <main className="mx-auto mt-8 max-w-[1100px] px-3 sm:px-6">
      <Suspense
        fallback={
          <p className="text-mist/50">
            Checking every link… (can take a few seconds)
          </p>
        }
      >
        <Servers searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}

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

  const rows = await checkSources(await allSources());
  const media = await getMediaMany(rows.map((r) => r.media_id));
  const name = (id: number) => {
    const m = media.get(id);
    return m ? titleOf(m) : `AniList #${id}`;
  };

  const broken = rows.filter((r) => r.is_active && r.status === "unavailable");
  const counts = {
    on: rows.filter((r) => r.is_active).length,
    off: rows.filter((r) => !r.is_active).length,
    broken: rows.filter((r) => r.status === "unavailable").length,
    unknown: rows.filter((r) => r.status === "unknown").length,
  };

  const shown = rows
    .filter((r) => (show ? r.media_id === show : true))
    .filter((r) => (provider ? r.provider === provider : true))
    .filter((r) =>
      state === "on"
        ? r.is_active
        : state === "off"
          ? !r.is_active
          : state === "broken"
            ? r.status === "unavailable"
            : state === "unknown"
              ? r.status === "unknown"
              : true,
    )
    .sort(
      (a, b) =>
        name(a.media_id).localeCompare(name(b.media_id)) ||
        b.episode - a.episode,
    );
  const showOptions = [...new Set(rows.map((r) => r.media_id))].sort((a, b) =>
    name(a).localeCompare(name(b)),
  );

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat
          label="Switched on"
          value={counts.on}
          href="/admin/servers?state=on"
        />
        <Stat
          label="Switched off"
          value={counts.off}
          href="/admin/servers?state=off"
        />
        <Stat
          label="Broken"
          value={
            <span className={counts.broken ? "text-cinnabar" : undefined}>
              {counts.broken}
            </span>
          }
          note="Provider says gone or private"
          href="/admin/servers?state=broken"
        />
        <Stat
          label="Can't verify"
          value={counts.unknown}
          note="OK.ru has no public check"
          href="/admin/servers?state=unknown"
        />
      </div>

      <Panel
        title="All episode servers"
        desc="Every server on the site. Link checks are remembered for an hour; re-check to ask every provider again."
        action={
          <div className="flex flex-wrap gap-2">
            <form action={recheckLinks}>
              <button className="rounded-lg border border-jade/40 px-3 py-1.5 text-xs font-bold text-jade hover:bg-jade hover:text-ink">
                Re-check all links
              </button>
            </form>
            {broken.length > 0 && (
              <form action={switchOffBroken}>
                <button className="rounded-lg bg-cinnabar px-3 py-1.5 text-xs font-bold text-white hover:brightness-110">
                  Switch off {broken.length} broken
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
          {shown.length} of {rows.length} servers
          {shown.length > 300 ? " · showing the first 300" : ""}
        </p>
        {shown.length ? (
          <ul className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.06]">
            {shown.slice(0, 300).map((r) => {
              const m = media.get(r.media_id);
              const st = STATUS[r.status];
              return (
                <li
                  key={r.id}
                  className={`flex flex-wrap items-center gap-3 p-3 ${r.is_active ? "" : "opacity-60"}`}
                >
                  <Cover src={m?.coverImage.large} w={28} />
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
            {rows.length
              ? "No servers match these filters."
              : "No servers yet. Add them from a show's page."}
          </p>
        )}
      </Panel>
    </div>
  );
}
