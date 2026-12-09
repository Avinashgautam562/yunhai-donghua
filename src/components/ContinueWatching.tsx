import Link from "next/link";
import {
  accountsEnabled,
  createClient,
  getViewer,
} from "@/lib/supabase/server";
import { SectionTitle } from "./ui";
import { HistoryCard, type HistoryRow } from "./HistoryCard";
import { GuestContinueWatching } from "./guest";

export type { HistoryRow };

/** Homepage row: account history when signed in, browser history for guests. Render inside <Suspense fallback={null}>. */
export async function ContinueWatching() {
  const viewer = accountsEnabled ? await getViewer() : null;
  if (!viewer) return <GuestContinueWatching />;
  const supabase = await createClient();
  const { data } = await supabase
    .from("watch_history")
    .select("media_id,title,cover,last_episode,updated_at")
    .order("updated_at", { ascending: false })
    .limit(8);
  const rows = (data ?? []) as HistoryRow[];
  if (!rows.length) return null;

  return (
    <section>
      <SectionTitle
        glyph="续"
        title="Continue Watching"
        sub={`Welcome back${viewer.name ? `, ${viewer.name.split(" ")[0]}` : ""}`}
        action={
          <Link
            href="/me#history"
            className="shrink-0 text-xs font-semibold uppercase tracking-wider text-jade hover:text-white"
          >
            History →
          </Link>
        }
      />
      <div className="scrollbar-none -mx-3 flex snap-x gap-3 overflow-x-auto px-3 pb-2">
        {rows.map((r) => (
          <HistoryCard key={r.media_id} row={r} />
        ))}
      </div>
    </section>
  );
}
