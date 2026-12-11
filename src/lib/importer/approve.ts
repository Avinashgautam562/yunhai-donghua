import "server-only";
// Bulk approval of a show group from the import review queue. Shared by the admin action (after the admin
// check) and local maintenance scripts. Not a server action: never import this from a "use server" file's exports.
import { getMediaBatch } from "@/lib/anilist";
import { mapLimit } from "@/lib/admin-data";
import { sourcesAdminEnabled } from "@/lib/sources";
import { saveImported, shiftKey } from "./index";
import { linkEpisodes } from "../model/link";
import { IMPORT_CHANNELS } from "./channels";
import { normName, parseTitleFor } from "./parse";
import {
  readImports,
  readSettings,
  updateImports,
  writeSettings,
  type ImportItem,
} from "./state";
import { videoDetails, type VideoInfo } from "./youtube-api";
import { notifyNewEpisodes } from "../push";

export type ImportFormState = { ok?: string; error?: string } | null;

const int = (v: FormDataEntryValue | null) => {
  const n = Number(v);
  return Number.isInteger(n) ? n : NaN;
};

/** "137683" or an AniList / Yunhai link → show id. */
function showIdFrom(v: FormDataEntryValue | null) {
  const m = String(v ?? "").match(/(?:anime\/)?(\d{1,7})/);
  return m ? Number(m[1]) : NaN;
}

/** Most uploads one click saves; the rest stay in review for the next click (keeps a request well under a minute). */
export const GROUP_BATCH = 150;

export function groupItems(
  items: Record<string, ImportItem>,
  channel: string,
  name: string,
) {
  const key = normName(name);
  return Object.values(items)
    .filter(
      (i) =>
        i.status === "pending" &&
        i.channelId === channel &&
        i.name &&
        normName(i.name) === key,
    )
    .sort((a, b) => (a.episode ?? 0) - (b.episode ?? 0));
}

/** Matches the importer only held back because the channel is review-only, or a worked-out season number. */
const isSafeGuess = (i: ImportItem) =>
  !!i.mediaId &&
  !!i.episode &&
  (i.reason?.startsWith("Review-only channel") ||
    i.reason?.startsWith("Numbered straight through"));

/** The show's display title, for the import record when the admin picked a different show than the guess. */
export async function titleFor(media: number): Promise<string | undefined> {
  try {
    const m = (await getMediaBatch([media]))[0];
    return m?.title.english ?? m?.title.romaji ?? m?.title.native ?? undefined;
  } catch {
    return undefined;
  }
}

/** The channel's own episode number, read from the title again (item.episode may already be worked out). */
function channelEpisode(i: ImportItem): number | null {
  const ch = IMPORT_CHANNELS.find((c) => c.id === i.channelId);
  if (ch && i.title) {
    const p = parseTitleFor(i.title, ch.parser);
    if (p.kind === "episode") return p.episode;
  }
  return i.episode ?? null;
}

/**
 * Approve a whole show group at once.
 * mode "guess": each upload with the show and episode the importer worked out.
 * mode "show": every upload as the given AniList show, episode = the channel's number + shift.
 * Every upload still goes through the same YouTube checks as a single approval.
 */
export async function approveGroupCore(
  form: FormData,
  opts: { onSaved?: (added: number) => void } = {},
): Promise<ImportFormState> {
  if (!sourcesAdminEnabled) return { error: "Add SUPABASE_SECRET_KEY first." };
  const channel = String(form.get("channel") ?? "");
  const name = String(form.get("name") ?? "");
  const mode = form.get("mode") === "show" ? "show" : "guess";
  const ch = IMPORT_CHANNELS.find((c) => c.id === channel);
  if (!ch || !name) return { error: "Unknown group." };
  let media = NaN;
  let shift = 0;
  if (mode === "show") {
    media = showIdFrom(form.get("show"));
    shift = int(form.get("shift") || "0");
    if (!(media > 0)) return { error: "Enter the show's AniList id or link." };
    if (Number.isNaN(shift))
      return { error: "The shift must be a whole number." };
  }
  // optional range of the channel's own episode numbers: one AniList season per range when the channel
  // numbers straight through seasons that AniList lists separately
  const from = form.get("from") ? int(form.get("from")) : null;
  const to = form.get("to") ? int(form.get("to")) : null;
  if (
    (from != null && Number.isNaN(from)) ||
    (to != null && Number.isNaN(to)) ||
    (from != null && to != null && from > to)
  )
    return { error: "The EP range must be two whole numbers, low to high." };
  const match = String(form.get("match") ?? "").trim().toLowerCase();
  const exclude = String(form.get("exclude") ?? "").trim().toLowerCase();
  const inRange = (raw: number | null | undefined) =>
    (from == null && to == null) ||
    (raw != null && (from == null || raw >= from) && (to == null || raw <= to));
  // Youku/Bilibili never apply a learned shift, so remembering the show with a shift would misnumber later uploads
  const remember =
    mode === "show" &&
    form.get("remember") === "on" &&
    (ch.parser !== "default" || shift === 0);

  const group = groupItems((await readImports()).items, channel, name);
  const plan: { it: ImportItem; media: number; episode: number }[] = [];
  let unusable = 0;
  for (const it of group) {
    // "as guessed" only takes the safe kinds; any other question needs a deliberate "as this show"
    if (mode === "guess" && !isSafeGuess(it)) {
      unusable++;
      continue;
    }
    const m = mode === "show" ? media : it.mediaId;
    const raw = mode === "show" ? channelEpisode(it) : it.episode;
    if (mode === "show" && !inRange(raw)) continue; // outside the range: stays in review, untouched
    // optional title filters: one show name can cover two series that both start at EP1
    const t = (it.title ?? "").toLowerCase();
    if (match && !t.includes(match)) continue;
    if (exclude && t.includes(exclude)) continue;
    const ep = raw == null ? NaN : mode === "show" ? raw + shift : raw;
    if (!m || !(ep >= 1)) unusable++;
    else plan.push({ it, media: m, episode: ep });
  }
  // one upload per episode: the earliest wins; re-uploads and split parts (（上）/（下）, Part 2) stay in review
  const PART = /[（(【\[]\s*(上|中|下|part\s*\d)\s*[)）】\]]/i;
  plan.sort((a, b) =>
    (a.it.publishedAt ?? "").localeCompare(b.it.publishedAt ?? ""),
  );
  const taken = new Set<string>();
  // "parts" = the channel numbers each part as its own episode (EP01 …（上）, EP02 …（下）)
  const partsAreEpisodes = form.get("parts") === "on";
  let held = 0;
  for (let k = 0; k < plan.length; k++) {
    const { it, media: m, episode: e } = plan[k];
    const key = `${m}:${e}`;
    if ((!partsAreEpisodes && PART.test(it.title ?? "")) || taken.has(key)) {
      plan.splice(k--, 1);
      held++;
    } else taken.add(key);
  }
  if (!plan.length)
    return {
      error:
        mode === "guess"
          ? "None of these uploads is a plain “would add” or worked-out match. Check them and use “Approve all as this show”."
          : "No upload works out to episode 1 or later with that shift.",
    };
  const batch = plan.slice(0, GROUP_BATCH);

  // one YouTube request per 50 uploads, instead of one per upload
  let details: Map<string, VideoInfo> | null = null;
  if (process.env.YOUTUBE_API_KEY) {
    try {
      details = await videoDetails(batch.map((b) => b.it.videoId));
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
  }
  const results = await mapLimit(batch, 6, async (b) => ({
    b,
    saved: await saveImported(
      b.it,
      b.media,
      b.episode,
      details ? (details.get(b.it.videoId) ?? null) : undefined,
    ),
  }));

  const now = new Date().toISOString();
  const picked = mode === "show" ? await titleFor(media) : undefined;
  let added = 0;
  let dup = 0;
  const failed: string[] = [];
  // review-only channels: publish this show's new episodes without review from now on
  const key = shiftKey(ch.id, name);
  let auto: { media: number; shift: number } | null = null;
  let autoNote = "";
  if (ch.reviewOnly && form.get("auto") === "on") {
    if (mode === "show") auto = { media, shift };
    else {
      // "as guessed": only if every approved upload is the same show with the same numbering difference
      const pairs = new Set(
        results
          .filter((r) => typeof r.saved !== "object")
          .map((r) => {
            const raw = channelEpisode(r.b.it);
            return raw == null ? "?" : `${r.b.media}:${r.b.episode - raw}`;
          }),
      );
      const [only] = [...pairs];
      if (pairs.size === 1 && only !== "?") {
        const [m, d] = only.split(":").map(Number);
        auto = { media: m, shift: d };
      } else
        autoNote =
          "Automatic publishing not turned on: these episodes don't all map to one show the same way. Use “Approve all as this show” to turn it on.";
    }
  }
  const settings =
    (remember && ch.parser !== "default") || auto
      ? await readSettings()
      : null;
  if (settings)
    await writeSettings({
      episodeShift: {
        ...settings.episodeShift,
        [key]: auto ? auto.shift : shift,
      },
      ...(auto
        ? { autoPublish: { ...settings.autoPublish, [key]: auto.media } }
        : {}),
    });
  await updateImports((s) => {
    for (const { b, saved } of results) {
      if (typeof saved === "object") {
        failed.push(`EP${b.episode}: ${saved.error}`);
        continue;
      }
      if (saved === "added") added++;
      else dup++;
      s.items[b.it.videoId] = {
        ...s.items[b.it.videoId],
        status: "added",
        mediaId: b.media,
        episode: b.episode,
        showTitle: b.media === b.it.mediaId ? b.it.showTitle : picked,
        reason: saved === "duplicate" ? "Was already a server" : undefined,
        updatedAt: now,
      };
    }
    if (remember) s.names[normName(name)] = media;
    if (auto) s.names[normName(name)] = auto.media;
  });
  if (added) await linkEpisodes(); // dual write: link the new videos to their episodes
  opts.onSaved?.(added);
  // followers hear about recent uploads only (an old back catalogue notifies nobody)
  await notifyNewEpisodes(
    results
      .filter((r) => r.saved === "added")
      .map((r) => ({ mediaId: r.b.media, episode: r.b.episode, publishedAt: r.b.it.publishedAt })),
  ).catch(() => 0);
  const left = plan.length - batch.length;
  const msg = [
    `${added} added`,
    dup && `${dup} were already servers`,
    left && `${left} more left: click again`,
    held &&
      `${held} re-upload${held === 1 ? "" : "s"} or split part${held === 1 ? "" : "s"} of the same episode stay in review`,
    unusable &&
      `${unusable} stay in review (${mode === "guess" ? "they have other questions" : "no usable episode number"})`,
    auto && "new episodes will now publish automatically",
    autoNote,
  ]
    .filter(Boolean)
    .join(" · ");
  return failed.length
    ? {
        error: `${msg}. Not added (${failed.length}): ${failed.slice(0, 4).join("; ")}${failed.length > 4 ? " …" : ""}`,
      }
    : { ok: `${msg}.` };
}

