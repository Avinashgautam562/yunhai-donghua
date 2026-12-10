import "server-only";
import { allSources, mapLimit } from "../admin-data";
import { adminDb, type SourceRow } from "../sources";
import { readImports, type RecheckSummary } from "./state";
import { playability, regionNote, videoDetails } from "./youtube-api";

/**
 * Daily re-check of YouTube servers (1 quota unit per 50 videos).
 * - Imported servers that became deleted, private, non-embeddable or blocked everywhere are switched off
 *   (is_active = false, off_reason set). Rows are never deleted, and is_default is left alone.
 * - Servers this re-check switched off are switched back on when the video is playable again.
 *   Servers switched off by an admin (no off_reason) are never touched.
 * - Manually added YouTube servers are only reported.
 * - Every checked row gets fresh made-for-kids, region lists, title and checked_at (YouTube's 30-day refresh rule).
 * switchOff = false ("report only"): the YouTube details are still refreshed, but no server is switched off or on;
 * the summary says what would happen. write = false: nothing at all is written (for tests).
 */

const same = (a: string[] | null | undefined, b: string[] | null) =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

export async function recheckSources(opts: {
  switchOff: boolean;
  write?: boolean;
}): Promise<RecheckSummary> {
  const write = opts.write ?? true;
  const apply = opts.switchOff && write;
  const sum: RecheckSummary = {
    at: new Date().toISOString(),
    applied: apply,
    checked: 0,
    switchedOff: [],
    restored: [],
    regionChanged: [],
    manualProblems: [],
  };
  const rows = (await allSources()).filter((r) => r.provider === "youtube");
  const imported = new Set(
    Object.values((await readImports()).items)
      .filter((i) => i.status === "added")
      .map((i) => i.videoId),
  );
  const info = await videoDetails(rows.map((r) => r.video_id));
  sum.checked = rows.length;
  const now = new Date().toISOString();
  const db = write ? adminDb() : null;
  const touchOnly: string[] = [];
  const patches: { id: string; patch: Record<string, unknown> }[] = [];
  const at = (r: SourceRow) => ({
    videoId: r.video_id,
    mediaId: r.media_id,
    episode: r.episode,
  });

  for (const r of rows) {
    const v = info.get(r.video_id);
    const ok = playability(v);
    // "review" (unlisted) still plays, so only "wait" problems count as broken here
    const broken = !ok.ok && ok.action === "wait" ? ok.reason : null;
    const isImported = imported.has(r.video_id);
    const patch: Record<string, unknown> = {};

    if (v) {
      if (
        !same(r.region_allowed, v.regionAllowed) ||
        !same(r.region_blocked, v.regionBlocked)
      ) {
        patch.region_allowed = v.regionAllowed;
        patch.region_blocked = v.regionBlocked;
        // first fill after the migration isn't a "change"
        if (r.checked_at)
          sum.regionChanged.push({
            ...at(r),
            note: regionNote(v) ?? "Now plays everywhere",
          });
      }
      if (r.made_for_kids !== v.madeForKids)
        patch.made_for_kids = v.madeForKids;
      if (v.title && r.title !== v.title.slice(0, 300))
        patch.title = v.title.slice(0, 300);
    }

    if (broken && r.is_active) {
      if (isImported) {
        patch.is_active = false;
        patch.off_reason = broken.slice(0, 200);
        sum.switchedOff.push({ ...at(r), reason: broken });
      } else sum.manualProblems.push({ ...at(r), reason: broken });
    } else if (!broken && !r.is_active && r.off_reason && isImported) {
      patch.is_active = true;
      patch.off_reason = null;
      sum.restored.push(at(r));
    } else if (
      broken &&
      !r.is_active &&
      r.off_reason &&
      r.off_reason !== broken.slice(0, 200)
    ) {
      patch.off_reason = broken.slice(0, 200);
    }

    if (!apply) {
      delete patch.is_active;
      delete patch.off_reason;
    }
    if (Object.keys(patch).length) patches.push({ id: r.id, patch });
    else touchOnly.push(r.id);
  }
  if (!db) return sum;

  const errors = await mapLimit(patches, 8, async ({ id, patch }) => {
    const { error } = await db
      .from("episode_sources")
      .update({ ...patch, checked_at: now, updated_at: now })
      .eq("id", id);
    return error?.message ?? null;
  });
  const firstError = errors.find(Boolean);
  if (firstError) sum.error = `episode_sources: ${firstError}`;

  for (let i = 0; db && i < touchOnly.length; i += 200) {
    const { error } = await db
      .from("episode_sources")
      .update({ checked_at: now })
      .in("id", touchOnly.slice(i, i + 200));
    if (error) {
      sum.error = `episode_sources: ${error.message}`;
      break;
    }
  }
  return sum;
}
