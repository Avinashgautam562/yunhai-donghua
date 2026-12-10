import "server-only";
import {
  isLocalId,
  LOCAL_BASE,
  readLocalShows,
  synopsisFrom,
  writeLocalShows,
  type LocalShow,
} from "../local-shows";
import { adminDb, sourcesAdminEnabled } from "../sources";
import { approveGroupCore, groupItems } from "./approve";
import { IMPORT_CHANNELS } from "./channels";
import { readImports, readSettings, updateImports, writeSettings } from "./state";

/** The English name the channel gives the show in its titles, e.g. 【永夜之王 King of Eternal Night】EP01. */
export function guessEnglish(titles: string[], name: string): string | null {
  const counts = new Map<string, number>();
  for (const t of titles) {
    const after = t.split(name)[1];
    if (!after) continue;
    const m = after
      .replace(/^[》】\s:：]+/, "")
      .match(/^([A-Za-z0-9][A-Za-z0-9 ,.'’!?:&\-]*?)\s*(?:[】|｜《]|\s*\b(?:EP|Episode|S|Season)\s*\d|$)/i);
    const en = m?.[1]?.replace(/\s+(?:All Episodes|ENG ?SUB|MULTISUB)$/i, "").trim();
    // just an episode number, not a name
    if (en && en.length >= 3 && !/^(?:EP|Episode)?\s*\d+$/i.test(en)) counts.set(en, (counts.get(en) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

type YouTubeSnippet = {
  description: string;
  thumbnails: Record<string, { url: string } | undefined>;
};

async function snippetOf(videoId: string): Promise<YouTubeSnippet | null> {
  const key = process.env.YOUTUBE_API_KEY;
  if (!key) return null;
  try {
    const res = await fetch(
      `https://www.googleapis.com/youtube/v3/videos?part=snippet&id=${encodeURIComponent(videoId)}&key=${key}`,
    );
    const d = (await res.json()) as { items?: { snippet: YouTubeSnippet }[] };
    return d.items?.[0]?.snippet ?? null;
  } catch {
    return null;
  }
}

export type LocalInput = {
  channel: string;
  name: string;
  title?: string;
  native?: string;
  description?: string;
  genres?: string[];
  episodes?: number | null;
  synonyms?: string[];
  /** Only uploads whose title contains this (one show name can cover two seasons). */
  match?: string;
  exclude?: string;
  /** The channel numbers each part（上）/（下）as its own episode. */
  partsAreEpisodes?: boolean;
};

/**
 * Make a Yunhai page for one pending show group (one channel's show name) and put its uploads on it.
 * Blank fields are filled from the uploads: English name from the titles, synopsis and cover from the
 * first episode's YouTube details. New uploads of the show then publish to the page automatically.
 */
export async function createLocalShowCore(
  input: LocalInput,
  onSaved?: (added: number) => void,
): Promise<{ ok?: string; error?: string; id?: number }> {
  const ch = IMPORT_CHANNELS.find((c) => c.id === input.channel);
  const name = input.name.trim();
  if (!ch || !name) return { error: "Unknown group." };
  const match = input.match?.trim().toLowerCase();
  const exclude = input.exclude?.trim().toLowerCase();
  const group = groupItems((await readImports()).items, ch.id, name).filter((i) => {
    const t = (i.title ?? "").toLowerCase();
    return (!match || t.includes(match)) && (!exclude || !t.includes(exclude));
  });
  if (!group.length) return { error: `Nothing from 《${name}》 is waiting in review.` };

  const shows = await readLocalShows();
  const same = shows.find((s) => !s.movedTo && s.channelId === ch.id && s.name === name);
  if (same) return { error: `《${name}》 already has a Yunhai page (#${same.id}).` };

  const byEp = [...group].sort((a, b) => (a.episode ?? 1e9) - (b.episode ?? 1e9));
  const dates = group.map((i) => i.publishedAt ?? "").filter(Boolean).sort();
  const snip = await snippetOf(byEp[0].videoId);
  const syn = snip ? synopsisFrom(snip.description) : { text: "", episodes: null };
  const t = snip?.thumbnails;
  const cover = (t?.maxres ?? t?.standard ?? t?.high ?? t?.medium)?.url ?? null;
  const episodes = input.episodes ?? syn.episodes;
  const maxEp = Math.max(0, ...group.map((i) => i.episode ?? 0));
  const last = dates.at(-1);
  const recent = last ? Date.now() - Date.parse(last) < 21 * 86400_000 : false;
  const finished = (episodes != null && maxEp >= episodes) || !recent;

  const id = Math.max(LOCAL_BASE, ...shows.map((s) => s.id)) + 1;
  const show: LocalShow = {
    id,
    title: input.title?.trim() || guessEnglish(group.map((i) => i.title ?? ""), name) || name,
    native: input.native?.trim() || name,
    synonyms: [...new Set([name, ...(input.synonyms ?? [])])],
    description: input.description?.trim() || syn.text,
    cover,
    genres: input.genres ?? [],
    status: finished ? "FINISHED" : "RELEASING",
    episodes,
    year: dates[0] ? Number(dates[0].slice(0, 4)) : null,
    channelId: ch.id,
    name,
    createdAt: new Date().toISOString(),
  };
  await writeLocalShows([...shows, show]);

  const form = new FormData();
  form.set("channel", ch.id);
  form.set("name", name);
  form.set("mode", "show");
  form.set("show", String(id));
  form.set("shift", "0");
  form.set("remember", "on");
  if (match) form.set("match", match);
  if (exclude) form.set("exclude", exclude);
  if (input.partsAreEpisodes) form.set("parts", "on");
  if (!finished) form.set("auto", "on");
  let total = 0;
  const msgs: string[] = [];
  for (let round = 0; round < 6; round++) {
    let added = 0;
    const r = await approveGroupCore(form, { onSaved: (a) => (added = a) });
    total += added;
    if (r?.error) {
      if (!total) {
        await writeLocalShows(shows); // nothing went on it: take the page away again
        return { error: r.error };
      }
      msgs.push(r.error);
      break;
    }
    msgs.push(r?.ok ?? "");
    if (!r?.ok?.includes("more left")) break;
  }
  onSaved?.(total);
  return { ok: `Made “${show.title}” (#${id}). ${msgs.at(-1) ?? ""}`.trim(), id };
}

/** Edit a Yunhai page's details. */
export async function updateLocalShowCore(
  id: number,
  patch: Partial<Pick<LocalShow, "title" | "native" | "description" | "cover" | "genres" | "status" | "episodes" | "synonyms">>,
): Promise<{ ok?: string; error?: string }> {
  const shows = await readLocalShows();
  const i = shows.findIndex((s) => s.id === id && !s.movedTo);
  if (i === -1) return { error: "No such Yunhai page." };
  shows[i] = { ...shows[i], ...patch };
  await writeLocalShows(shows);
  return { ok: "Saved." };
}

/**
 * AniList has the show now: move its episodes (and the importer's memory of the name) to AniList's
 * id. The Yunhai page then redirects there.
 */
export async function moveLocalShowCore(
  id: number,
  to: number,
  shift = 0,
): Promise<{ ok?: string; error?: string; moved?: number }> {
  if (!isLocalId(id) || !(to > 0) || isLocalId(to)) return { error: "Enter the show's AniList id." };
  if (!sourcesAdminEnabled) return { error: "Needs the database." };
  const shows = await readLocalShows();
  const show = shows.find((s) => s.id === id && !s.movedTo);
  if (!show) return { error: "No such Yunhai page." };
  const db = adminDb();
  const { data: rows, error } = await db.from("episode_sources").select("id,episode").eq("media_id", id);
  if (error) return { error: error.message };
  for (const r of rows ?? []) {
    const { error: e } = await db
      .from("episode_sources")
      .update({ media_id: to, episode: r.episode + shift })
      .eq("id", r.id);
    if (e) return { error: `Moved part of it, then: ${e.message}` };
  }
  // new uploads of the show go to AniList's page from now on
  const settings = await readSettings();
  const keys = Object.entries(settings.autoPublish).filter(([, v]) => v === id).map(([k]) => k);
  const autoPublish = { ...settings.autoPublish };
  const episodeShift = { ...settings.episodeShift };
  for (const k of keys) {
    autoPublish[k] = to;
    if (shift) episodeShift[k] = (episodeShift[k] ?? 0) + shift;
  }
  await writeSettings({ autoPublish, episodeShift });
  await updateImports((s) => {
    for (const [k, v] of Object.entries(s.names)) if (v === id) s.names[k] = to;
    for (const it of Object.values(s.items))
      if (it.mediaId === id) {
        it.mediaId = to;
        if (it.episode != null) it.episode += shift;
      }
  });
  show.movedTo = to;
  await writeLocalShows(shows);
  return { ok: `Moved ${rows?.length ?? 0} servers to AniList #${to}.`, moved: rows?.length ?? 0 };
}
