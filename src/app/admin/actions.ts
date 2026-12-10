"use server";

import { refresh, updateTag } from "next/cache";
import { redirect } from "next/navigation";
import {
  adminAccountProblem,
  adminEmails,
  checkPassword,
  createSession,
  destroySession,
  requireAdmin,
} from "@/lib/auth";
import { STORE_TAG, updateStore } from "@/lib/store";
import { adminDb, sourcesAdminEnabled, SOURCES_TAG } from "@/lib/sources";
import { adapterFor, AVAILABILITY_TAG } from "@/lib/providers";
import { allSources, checkSources, getUser, mapLimit } from "@/lib/admin-data";
import { runImport, saveImported, shiftKey } from "@/lib/importer";
import { IMPORT_CHANNELS } from "@/lib/importer/channels";
import { parseTitleFor } from "@/lib/importer/parse";
import {
  readImports,
  readSettings,
  updateImports,
  writeLastRecheck,
  writeSettings,
} from "@/lib/importer/state";
import { recheckSources } from "@/lib/importer/recheck";
import { videoDetails, type VideoInfo } from "@/lib/importer/youtube-api";
import { getMediaBatch } from "@/lib/anilist";
import { subscribeAll } from "@/lib/importer/websub";
import type { ImportItem } from "@/lib/importer/state";
import { normName } from "@/lib/importer/parse";
import { PROVIDER_META } from "@/lib/providers/meta";

export type FormState = { ok?: string; error?: string } | null;

const int = (v: FormDataEntryValue | null) => {
  const n = Number(v);
  return Number.isInteger(n) ? n : NaN;
};

function mediaId(form: FormData) {
  const id = int(form.get("id"));
  if (!(id > 0)) throw new Error("Bad show id");
  return id;
}

// Very small brute-force brake: per-process counter of recent failures.
let failures: number[] = [];

export async function login(_: FormState, form: FormData): Promise<FormState> {
  const now = Date.now();
  failures = failures.filter((t) => now - t < 15 * 60_000);
  if (failures.length >= 10)
    return { error: "Too many attempts. Wait 15 minutes." };

  const accountProblem = await adminAccountProblem();
  if (accountProblem) return { error: accountProblem };
  const password = String(form.get("password") ?? "");
  if (!checkPassword(password)) {
    failures.push(now);
    await new Promise((r) => setTimeout(r, 600));
    return { error: "Wrong password." };
  }
  await createSession();
  redirect("/admin");
}

export async function logout() {
  await destroySession();
  redirect("/admin/login");
}

/** "2026-12-14T10:00" entered as China Standard Time (UTC+8), the time donghua release in. */
function parseBeijing(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return NaN;
  return Math.floor(Date.parse(`${value}:00+08:00`) / 1000);
}

export async function saveSchedule(
  _: FormState,
  form: FormData,
): Promise<FormState> {
  await requireAdmin();
  const id = mediaId(form);
  const anchorEpisode = int(form.get("episode"));
  const anchorAt = parseBeijing(String(form.get("airsAt") ?? ""));
  const intervalDays = int(form.get("interval"));
  if (!(anchorEpisode >= 1))
    return { error: "Episode number must be 1 or more." };
  if (Number.isNaN(anchorAt))
    return { error: "Pick the date and time it airs." };
  if (!(intervalDays >= 1 && intervalDays <= 31))
    return { error: "Repeat must be between 1 and 31 days." };

  await updateStore((s) => {
    s.shows[id] = {
      ...s.shows[id],
      schedule: { anchorEpisode, anchorAt, intervalDays },
    };
  });
  updateTag(STORE_TAG);
  return { ok: "Schedule saved." };
}

export async function clearSchedule(form: FormData) {
  await requireAdmin();
  const id = mediaId(form);
  await updateStore((s) => {
    if (s.shows[id]) delete s.shows[id].schedule;
  });
  updateTag(STORE_TAG);
}

export async function saveOffset(
  _: FormState,
  form: FormData,
): Promise<FormState> {
  await requireAdmin();
  const id = mediaId(form);
  const offset = int(form.get("offset"));
  if (Number.isNaN(offset) || Math.abs(offset) > 5000)
    return { error: "Offset must be a whole number." };
  await updateStore((s) => {
    s.shows[id] = { ...s.shows[id], offset: offset || undefined };
  });
  updateTag(STORE_TAG);
  return {
    ok: offset
      ? `AniList episode numbers now shown +${offset}.`
      : "Offset removed.",
  };
}

/** Coverage page: follow a show even before it has servers. */
export async function setTracked(form: FormData) {
  await requireAdmin();
  const id = mediaId(form);
  const on = form.get("on") === "1";
  await updateStore((s) => {
    s.shows[id] = { ...s.shows[id], tracked: on || undefined };
  });
  updateTag(STORE_TAG);
}

// ---- episode video sources (Supabase: episode_sources) ------------------------

export type SourceFormState = {
  ok?: string;
  error?: string;
  warning?: string;
} | null;

const text = (form: FormData, key: string, max: number) => {
  const v = String(form.get(key) ?? "")
    .replace(/\s+/g, " ")
    .trim();
  return v ? v.slice(0, max) : null;
};

/** Only one default per episode: clear the others first. */
async function clearDefault(media: number, episode: number, except?: string) {
  let q = adminDb()
    .from("episode_sources")
    .update({ is_default: false })
    .eq("media_id", media)
    .eq("episode", episode)
    .eq("is_default", true);
  if (except) q = q.neq("id", except);
  const { error } = await q;
  if (error) throw new Error(error.message);
}

export async function addSource(
  _: SourceFormState,
  form: FormData,
): Promise<SourceFormState> {
  await requireAdmin();
  if (!sourcesAdminEnabled)
    return { error: "Add SUPABASE_SECRET_KEY to the server settings first." };
  const media = mediaId(form);
  const episode = int(form.get("episode"));
  if (!(episode >= 1 && episode <= 100000))
    return { error: "Episode number must be 1 or more." };
  const adapter = adapterFor(form.get("provider"));
  if (!adapter) return { error: "Choose a provider." };
  const input = String(form.get("url") ?? "").trim();
  if (!input) return { error: "Paste the video link." };

  const res = await adapter.resolve(input);
  if (!res.ok) return { error: res.error };
  const src = res.source;

  const isDefault = form.get("is_default") === "on";
  const order = int(form.get("sort_order"));
  if (isDefault) await clearDefault(media, episode);
  const { error } = await adminDb()
    .from("episode_sources")
    .insert({
      media_id: media,
      episode,
      provider: adapter.id,
      video_id: src.videoId,
      embed_url: src.embedUrl,
      label: text(form, "label", 40),
      language: text(form, "language", 40) ?? "Chinese · English sub",
      quality: text(form, "quality", 20),
      // unverifiable providers start switched off, so a human checks them first
      is_active: form.get("is_active") === "on",
      is_default: isDefault,
      sort_order: Number.isInteger(order) ? order : 0,
      title: src.title?.slice(0, 300) ?? null,
      uploader: src.uploader?.slice(0, 200) ?? null,
      uploader_url: src.uploaderUrl?.slice(0, 500) ?? null,
      thumbnail: src.thumbnail?.slice(0, 1000) ?? null,
    });
  if (error) {
    if (error.code === "23505")
      return { error: "That video is already a source for this episode." };
    return { error: `Couldn't save: ${error.message}` };
  }
  updateTag(SOURCES_TAG);
  const who = src.uploader ? ` from ${src.uploader}` : "";
  return {
    ok: `Episode ${episode}: ${PROVIDER_META[adapter.id].name} source added${src.title ? ` (“${src.title}”)` : ""}${who}.`,
    warning: src.warning,
  };
}

export async function updateSource(
  _: SourceFormState,
  form: FormData,
): Promise<SourceFormState> {
  await requireAdmin();
  const id = String(form.get("source") ?? "");
  const order = int(form.get("sort_order"));
  const { error } = await adminDb()
    .from("episode_sources")
    .update({
      label: text(form, "label", 40),
      language: text(form, "language", 40) ?? "Chinese · English sub",
      quality: text(form, "quality", 20),
      sort_order: Number.isInteger(order) ? order : 0,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id);
  if (error) return { error: error.message };
  updateTag(SOURCES_TAG);
  return { ok: "Saved." };
}

export async function toggleSource(form: FormData) {
  await requireAdmin();
  const id = String(form.get("source") ?? "");
  const on = form.get("on") === "1";
  // a switched-off source can't stay the default
  await adminDb()
    .from("episode_sources")
    .update({
      is_active: on,
      ...(on ? {} : { is_default: false }),
      off_reason: null, // the admin decided: the daily re-check won't switch it back
      updated_at: new Date().toISOString(),
    })
    .eq("id", id);
  updateTag(SOURCES_TAG);
}

export async function makeDefaultSource(form: FormData) {
  await requireAdmin();
  const id = String(form.get("source") ?? "");
  const media = mediaId(form);
  const episode = int(form.get("episode"));
  await clearDefault(media, episode, id);
  await adminDb()
    .from("episode_sources")
    .update({
      is_default: true,
      is_active: true,
      off_reason: null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id);
  updateTag(SOURCES_TAG);
}

export async function deleteSource(form: FormData) {
  await requireAdmin();
  await adminDb()
    .from("episode_sources")
    .delete()
    .eq("id", String(form.get("source") ?? ""));
  updateTag(SOURCES_TAG);
}

// ── servers page ────────────────────────────────────────────────────────────

/** Forget cached link checks, so the next page load asks every provider again. */
export async function recheckLinks() {
  await requireAdmin();
  updateTag(AVAILABILITY_TAG);
  updateTag(SOURCES_TAG);
}

/** Switch off every active source whose provider says the video is gone or private. */
export async function switchOffBroken(): Promise<void> {
  await requireAdmin();
  const checked = await checkSources(
    (await allSources()).filter((r) => r.is_active),
  );
  const broken = checked
    .filter((r) => r.status === "unavailable")
    .map((r) => r.id);
  if (!broken.length) return;
  await adminDb()
    .from("episode_sources")
    .update({
      is_active: false,
      is_default: false,
      off_reason: null, // switched off by the admin: never switched back on automatically
      updated_at: new Date().toISOString(),
    })
    .in("id", broken);
  updateTag(SOURCES_TAG);
}

// ── users ───────────────────────────────────────────────────────────────────

/** The admin's own accounts can't be blocked or deleted from the panel (no locking yourself out). */
async function targetUser(form: FormData) {
  await requireAdmin();
  const user = await getUser(String(form.get("user") ?? ""));
  if (!user) throw new Error("No such user");
  if (user.email && adminEmails().includes(user.email.toLowerCase()))
    throw new Error("Admin accounts can't be changed here");
  return user;
}

export async function blockUser(form: FormData) {
  const user = await targetUser(form);
  // ~100 years: they can't sign in or refresh a session until unblocked
  await adminDb().auth.admin.updateUserById(user.id, {
    ban_duration: "876000h",
  });
  redirect(`/admin/users/${user.id}`);
}

export async function unblockUser(form: FormData) {
  const user = await targetUser(form);
  await adminDb().auth.admin.updateUserById(user.id, { ban_duration: "none" });
  redirect(`/admin/users/${user.id}`);
}

export async function deleteUser(
  _: FormState,
  form: FormData,
): Promise<FormState> {
  const user = await targetUser(form);
  const typed = String(form.get("confirm") ?? "")
    .trim()
    .toLowerCase();
  if (!user.email || typed !== user.email.toLowerCase())
    return { error: "Type the account's email exactly to confirm." };
  // bookmarks and history go with it (on delete cascade)
  const { error } = await adminDb().auth.admin.deleteUser(user.id);
  if (error) return { error: error.message };
  redirect("/admin/users?deleted=1");
}

// ── YouTube importer ────────────────────────────────────────────────────────

export type ImportFormState = { ok?: string; error?: string } | null;

export async function runImportNow(
  _: ImportFormState,
  form: FormData,
): Promise<ImportFormState> {
  await requireAdmin();
  if (!sourcesAdminEnabled) return { error: "Add SUPABASE_SECRET_KEY first." };
  const r = await runImport({
    recheckReview: form.get("recheck") === "1",
    trigger: "manual",
  });
  if (r.added) updateTag(SOURCES_TAG);
  refresh(); // show the new lists on this page
  const parts = [
    `Looked at ${r.seen} uploads`,
    `${r.added} added`,
    r.pending && `${r.pending} need your review`,
    r.waiting && `${r.waiting} not embeddable yet (retried next run)`,
  ].filter(Boolean);
  return r.errors.length
    ? { error: `${parts.join(" · ")}. Problems: ${r.errors.join("; ")}` }
    : { ok: `${parts.join(" · ")}.` };
}

/** "137683" or an AniList / Yunhai link → show id. */
function showIdFrom(v: FormDataEntryValue | null) {
  const m = String(v ?? "").match(/(?:anime\/)?(\d{1,7})/);
  return m ? Number(m[1]) : NaN;
}

export async function approveImport(
  _: ImportFormState,
  form: FormData,
): Promise<ImportFormState> {
  await requireAdmin();
  const videoId = String(form.get("video") ?? "");
  const media = showIdFrom(form.get("show"));
  const episode = int(form.get("episode"));
  if (!(media > 0)) return { error: "Enter the show's AniList id or link." };
  if (!(episode >= 1)) return { error: "Enter the episode number." };
  const item = (await readImports()).items[videoId];
  if (!item) return { error: "That upload isn't in the import list any more." };
  const saved = await saveImported(item, media, episode);
  if (typeof saved === "object") return { error: saved.error };
  const remember = form.get("remember") === "on" && item.name;
  // new channels: remember how this channel's numbers map onto the site's (e.g. EP64 → episode 33)
  const ch = IMPORT_CHANNELS.find((c) => c.id === item.channelId);
  if (remember && ch && ch.parser !== "default" && item.title) {
    const p = parseTitleFor(item.title, ch.parser);
    if (p.kind === "episode") {
      const settings = await readSettings();
      await writeSettings({
        episodeShift: {
          ...settings.episodeShift,
          [shiftKey(ch.id, item.name!)]: episode - p.episode,
        },
      });
    }
  }
  const picked = media === item.mediaId ? undefined : await titleFor(media);
  await updateImports((s) => {
    s.items[videoId] = {
      ...item,
      status: "added",
      mediaId: media,
      episode,
      showTitle: media === item.mediaId ? item.showTitle : picked,
      reason: undefined,
      updatedAt: new Date().toISOString(),
    };
    if (remember) s.names[normName(item.name!)] = media;
  });
  updateTag(SOURCES_TAG);
  refresh();
  return {
    ok:
      saved === "duplicate"
        ? "Already a server; marked done."
        : `Added as episode ${episode}.`,
  };
}

export async function rejectImport(form: FormData) {
  await requireAdmin();
  const videoId = String(form.get("video") ?? "");
  const never = form.get("never") === "1";
  await updateImports((s) => {
    const item = s.items[videoId];
    if (!item) return;
    item.status = "rejected";
    item.updatedAt = new Date().toISOString();
    if (never && item.name) {
      const key = normName(item.name);
      s.names[key] = null;
      for (const it of Object.values(s.items))
        if (it.status === "pending" && it.name && normName(it.name) === key) {
          it.status = "rejected";
          it.reason = `You chose not to import 《${item.name}》`;
        }
    }
  });
  redirect("/admin/import");
}

/**
 * Approve every "Review-only channel: would add as …" (or, in that view, "Numbered straight through") item
 * on the current page (at most 50 per click).
 * Each one still goes through the same checks as a single approval.
 */
export async function approveShownImports(
  _: ImportFormState,
  form: FormData,
): Promise<ImportFormState> {
  await requireAdmin();
  const ids = form.getAll("video").map(String).slice(0, 50);
  const items = (await readImports()).items;
  let added = 0;
  let dup = 0;
  const failed: string[] = [];
  const done: string[] = [];
  for (const id of ids) {
    const it = items[id];
    if (
      !it ||
      it.status !== "pending" ||
      !it.mediaId ||
      !it.episode ||
      !(
        it.reason?.startsWith("Review-only channel") ||
        it.reason?.startsWith("Numbered straight through")
      )
    )
      continue;
    const saved = await saveImported(it, it.mediaId, it.episode);
    if (typeof saved === "object") {
      failed.push(
        `${it.showTitle ?? it.mediaId} ep ${it.episode}: ${saved.error}`,
      );
      continue;
    }
    if (saved === "added") added++;
    else dup++;
    done.push(id);
  }
  await updateImports((s) => {
    const now = new Date().toISOString();
    for (const id of done)
      s.items[id] = {
        ...s.items[id],
        status: "added",
        reason: undefined,
        updatedAt: now,
      };
  });
  if (added) updateTag(SOURCES_TAG);
  refresh();
  const msg = `${added} added${dup ? `, ${dup} were already servers` : ""}.`;
  return failed.length
    ? {
        error: `${msg} Not added: ${failed.slice(0, 5).join("; ")}${failed.length > 5 ? ` … +${failed.length - 5}` : ""}`,
      }
    : { ok: msg };
}

// ── bulk review: every pending upload of one show name from one channel ──

/** Most uploads one click saves; the rest stay in review for the next click (keeps a request well under a minute). */
const GROUP_BATCH = 150;

function groupItems(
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
async function titleFor(media: number): Promise<string | undefined> {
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
export async function approveGroup(
  _: ImportFormState,
  form: FormData,
): Promise<ImportFormState> {
  await requireAdmin();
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
  let held = 0;
  for (let k = 0; k < plan.length; k++) {
    const { it, media: m, episode: e } = plan[k];
    const key = `${m}:${e}`;
    if (PART.test(it.title ?? "") || taken.has(key)) {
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
  if (added) updateTag(SOURCES_TAG);
  refresh();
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

/** Reject every pending upload of one show name from one channel (the name isn't blocked for later uploads). */
export async function rejectGroup(form: FormData) {
  await requireAdmin();
  const channel = String(form.get("channel") ?? "");
  const name = String(form.get("name") ?? "");
  if (!channel || !name) return;
  await updateImports((s) => {
    const now = new Date().toISOString();
    for (const it of groupItems(s.items, channel, name)) {
      s.items[it.videoId] = {
        ...it,
        status: "rejected",
        reason: "Rejected with the whole show group",
        updatedAt: now,
      };
    }
  });
  refresh();
}

/** Stop publishing a show's new episodes automatically (they go back to review). */
export async function stopAutoPublish(form: FormData) {
  await requireAdmin();
  const key = String(form.get("key") ?? "");
  const settings = await readSettings();
  if (!(key in settings.autoPublish)) return;
  const autoPublish = { ...settings.autoPublish };
  delete autoPublish[key];
  await writeSettings({ autoPublish });
  refresh();
}

/** Ask YouTube's hub to (re)send upload alerts for every import channel. */
export async function subscribeAlertsNow(): Promise<ImportFormState> {
  await requireAdmin();
  const r = await subscribeAll();
  refresh();
  return r.errors.length
    ? { error: `${r.ok} requested. ${r.errors.join("; ")}` }
    : {
        ok: `Requested alerts for ${r.ok} channels. YouTube confirms each one within a minute or so.`,
      };
}

/** Re-check imported YouTube servers now. "apply" switches broken imported ones off; otherwise report only. */
export async function recheckNow(
  _: ImportFormState,
  form: FormData,
): Promise<ImportFormState> {
  await requireAdmin();
  if (!process.env.YOUTUBE_API_KEY) return { error: "Needs YOUTUBE_API_KEY." };
  const apply = form.get("apply") === "1";
  const r = await recheckSources({ switchOff: apply });
  await writeLastRecheck(r);
  if (apply && (r.switchedOff.length || r.restored.length))
    updateTag(SOURCES_TAG);
  refresh();
  const msg = `Checked ${r.checked} YouTube servers: ${r.switchedOff.length} ${apply ? "switched off" : "would be switched off"}, ${r.restored.length} ${apply ? "back on" : "would come back"}, ${r.regionChanged.length} region changes, ${r.manualProblems.length} manual servers look broken.`;
  return r.error ? { error: `${msg} Problem: ${r.error}` } : { ok: msg };
}

/** Daily cron: switch broken imported servers off (on) or only report them (off). */
export async function setRecheckApply(form: FormData) {
  await requireAdmin();
  await writeSettings({ recheckApply: form.get("on") === "1" });
  refresh();
}

/** Remember when the admin last looked at the import page ("new since your last visit"). */
export async function markImportSeen() {
  await requireAdmin();
  const { seenAt } = await readSettings();
  // only move forward once a minute, so a reload doesn't hide what was just shown
  if (!seenAt || Date.now() - Date.parse(seenAt) > 60_000)
    await writeSettings({ seenAt: new Date().toISOString() });
}
