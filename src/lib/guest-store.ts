"use client";

import { useSyncExternalStore } from "react";

/**
 * Guest bookmarks and history, kept in this browser's localStorage.
 * Same shape as the Supabase rows, so they can be merged into an account on sign-in.
 */

export type GuestBookmark = {
  media_id: number;
  title: string;
  cover: string | null;
  created_at: string;
};
export type GuestHistory = {
  media_id: number;
  title: string;
  cover: string | null;
  last_episode: number | null;
  updated_at: string;
};

const KEYS = {
  bookmarks: "yunhai:bookmarks:v1",
  history: "yunhai:history:v1",
} as const;
const LIMITS = { bookmarks: 200, history: 60 };
const EVENT = "yunhai:guest-store";

function read<T>(key: string): T[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function write(key: string, value: unknown[]) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage full or blocked (private mode): guest features just don't persist
  }
  cache.delete(key);
  window.dispatchEvent(new Event(EVENT));
}

// useSyncExternalStore needs stable snapshots: cache the parsed array until it changes.
const cache = new Map<string, unknown[]>();
function snapshot<T>(key: string): T[] {
  if (!cache.has(key)) cache.set(key, read<T>(key));
  return cache.get(key) as T[];
}

function subscribe(onChange: () => void) {
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEYS.bookmarks || e.key === KEYS.history) {
      cache.delete(e.key);
      onChange();
    }
  };
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onStorage); // other tabs
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

const EMPTY: never[] = [];

export function useGuestBookmarks() {
  return useSyncExternalStore(
    subscribe,
    () => snapshot<GuestBookmark>(KEYS.bookmarks),
    () => EMPTY as GuestBookmark[],
  );
}

export function useGuestHistory() {
  return useSyncExternalStore(
    subscribe,
    () => snapshot<GuestHistory>(KEYS.history),
    () => EMPTY as GuestHistory[],
  );
}

/** false during server render, true once running in the browser. */
export function useHydrated() {
  return useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
}

type Show = { mediaId: number; title: string; cover: string | null };

export function setGuestBookmark(show: Show, on: boolean) {
  const list = read<GuestBookmark>(KEYS.bookmarks).filter(
    (b) => b.media_id !== show.mediaId,
  );
  if (on) {
    list.unshift({
      media_id: show.mediaId,
      title: show.title,
      cover: show.cover,
      created_at: new Date().toISOString(),
    });
  }
  write(KEYS.bookmarks, list.slice(0, LIMITS.bookmarks));
}

export function recordGuestView(show: Show, episode: number | null) {
  const list = read<GuestHistory>(KEYS.history);
  const prev = list.find((h) => h.media_id === show.mediaId);
  const next: GuestHistory = {
    media_id: show.mediaId,
    title: show.title,
    cover: show.cover,
    last_episode: episode ?? prev?.last_episode ?? null,
    updated_at: new Date().toISOString(),
  };
  write(
    KEYS.history,
    [next, ...list.filter((h) => h.media_id !== show.mediaId)].slice(
      0,
      LIMITS.history,
    ),
  );
}

export function removeGuestHistory(mediaId: number) {
  write(
    KEYS.history,
    read<GuestHistory>(KEYS.history).filter((h) => h.media_id !== mediaId),
  );
}

export function clearGuestHistory() {
  write(KEYS.history, []);
}

export function takeGuestData() {
  return {
    bookmarks: read<GuestBookmark>(KEYS.bookmarks),
    history: read<GuestHistory>(KEYS.history),
  };
}

export function clearGuestData() {
  write(KEYS.bookmarks, []);
  write(KEYS.history, []);
}

// ---- guest profile ---------------------------------------------------------

const AVATAR_KEY = "yunhai:avatar:v1";
export type GuestAvatar = { id: number; name: string; image: string };

function readAvatar(): GuestAvatar | null {
  if (typeof window === "undefined") return null;
  try {
    const a = JSON.parse(localStorage.getItem(AVATAR_KEY) ?? "null");
    return a &&
      typeof a.id === "number" &&
      typeof a.image === "string" &&
      a.image.startsWith("https://s4.anilist.co/")
      ? a
      : null;
  } catch {
    return null;
  }
}

let avatarCache: { v: GuestAvatar | null } | null = null;
function subscribeAvatar(onChange: () => void) {
  const fire = () => {
    avatarCache = null;
    onChange();
  };
  const onStorage = (e: StorageEvent) => e.key === AVATAR_KEY && fire();
  window.addEventListener(EVENT, fire);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(EVENT, fire);
    window.removeEventListener("storage", onStorage);
  };
}

export function useGuestAvatar() {
  return useSyncExternalStore(
    subscribeAvatar,
    () => (avatarCache ??= { v: readAvatar() }).v,
    () => null,
  );
}

export function setGuestAvatar(a: GuestAvatar | null) {
  try {
    if (a)
      localStorage.setItem(
        AVATAR_KEY,
        JSON.stringify({ id: a.id, name: a.name, image: a.image }),
      );
    else localStorage.removeItem(AVATAR_KEY);
  } catch {}
  avatarCache = null;
  window.dispatchEvent(new Event(EVENT));
}

/** Merge a backup into this browser's lists. Returns how many items were new. */
export function mergeIntoGuest(data: {
  bookmarks: GuestBookmark[];
  history: GuestHistory[];
}) {
  const bookmarks = read<GuestBookmark>(KEYS.bookmarks);
  const haveB = new Set(bookmarks.map((b) => b.media_id));
  const addB = data.bookmarks.filter((b) => !haveB.has(b.media_id));
  const mergedB = [...bookmarks, ...addB].sort(
    (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at),
  );

  const byId = new Map(
    read<GuestHistory>(KEYS.history).map((h) => [h.media_id, h]),
  );
  let addH = 0;
  for (const h of data.history) {
    const cur = byId.get(h.media_id);
    if (!cur) addH++;
    if (!cur || Date.parse(h.updated_at) > Date.parse(cur.updated_at))
      byId.set(h.media_id, h);
  }
  const mergedH = [...byId.values()].sort(
    (a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at),
  );

  write(KEYS.bookmarks, mergedB.slice(0, LIMITS.bookmarks));
  write(KEYS.history, mergedH.slice(0, LIMITS.history));
  return { bookmarks: addB.length, history: addH };
}
