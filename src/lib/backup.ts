import type { GuestBookmark, GuestHistory } from "./guest-store";

/** The file people download with "Export my data" and load with "Import". */
export type Backup = {
  format: "yunhai-backup";
  version: 1;
  exported_at: string;
  profile: {
    name: string | null;
    avatar: { id: number; name: string; image: string } | null;
  };
  bookmarks: GuestBookmark[];
  history: GuestHistory[];
};

export function makeBackup(
  data: Omit<Backup, "format" | "version" | "exported_at">,
): Backup {
  return {
    format: "yunhai-backup",
    version: 1,
    exported_at: new Date().toISOString(),
    ...data,
  };
}

export function downloadBackup(b: Backup) {
  const blob = new Blob([JSON.stringify(b, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement("a"), {
    href: url,
    download: `yunhai-backup-${b.exported_at.slice(0, 10)}.json`,
  });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_ITEMS = 500;

function iso(v: unknown) {
  const t = typeof v === "string" ? Date.parse(v) : NaN;
  return Number.isFinite(t)
    ? new Date(Math.min(t, Date.now())).toISOString()
    : new Date().toISOString();
}
function show(v: Record<string, unknown>) {
  const id = Number(v.media_id);
  if (!Number.isInteger(id) || id <= 0) return null;
  const cover =
    typeof v.cover === "string" && v.cover.startsWith("https://s4.anilist.co/")
      ? v.cover
      : null;
  return {
    media_id: id,
    title: String(v.title ?? "Untitled").slice(0, 300),
    cover,
  };
}

/** Reads and checks a backup file. Throws an Error with a message fit to show the user. */
export async function readBackup(
  file: File,
): Promise<Pick<Backup, "bookmarks" | "history">> {
  if (file.size > MAX_BYTES)
    throw new Error("That file is too big to be a Yunhai backup.");
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(await file.text());
  } catch {
    throw new Error("That isn't a Yunhai backup file.");
  }
  if (raw?.format !== "yunhai-backup")
    throw new Error("That isn't a Yunhai backup file.");
  const list = (k: string) =>
    Array.isArray(raw[k])
      ? (raw[k] as Record<string, unknown>[]).slice(0, MAX_ITEMS)
      : [];
  const bookmarks = list("bookmarks").flatMap((b) => {
    const s = b && show(b);
    return s ? [{ ...s, created_at: iso(b.created_at) }] : [];
  });
  const history = list("history").flatMap((h) => {
    const s = h && show(h);
    const ep = Number(h?.last_episode);
    return s
      ? [
          {
            ...s,
            last_episode: Number.isInteger(ep) && ep > 0 ? ep : null,
            updated_at: iso(h.updated_at),
          },
        ]
      : [];
  });
  if (!bookmarks.length && !history.length)
    throw new Error("That backup has nothing in it to import.");
  return { bookmarks, history };
}
