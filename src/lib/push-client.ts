"use client";

/** Browser side of "Notify me": the service worker, permission, the push subscription and its follows. */

const PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "";
const LOCAL_KEY = "yunhai:follows:v1";
/** Fired on window whenever this browser's follow list changes (the header bell listens). */
export const FOLLOWS_EVENT = "yunhai:follows";

export type PushSupport =
  | "ok"
  | "unsupported" // this browser has no Web Push
  | "ios-install" // iPhone/iPad: only works once added to the Home Screen
  | "denied" // the visitor blocked notifications for this site
  | "off"; // not configured on this deployment

export function pushSupport(): PushSupport {
  if (!PUBLIC_KEY) return "off";
  const iOS =
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const standalone =
    window.matchMedia?.("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window))
    return iOS && !standalone ? "ios-install" : "unsupported";
  if (Notification.permission === "denied") return "denied";
  return "ok";
}

export function localFollows(): number[] {
  try {
    const v = JSON.parse(localStorage.getItem(LOCAL_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((n) => Number.isInteger(n)) : [];
  } catch {
    return [];
  }
}
function saveLocal(ids: number[]) {
  try {
    const before = localStorage.getItem(LOCAL_KEY);
    const next = JSON.stringify(ids);
    localStorage.setItem(LOCAL_KEY, next);
    if (before !== next) window.dispatchEvent(new Event(FOLLOWS_EVENT));
  } catch {}
}

function keyBytes(base64url: string) {
  const pad = "=".repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

async function registration() {
  await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
  return navigator.serviceWorker.ready;
}

/** This browser's push subscription; with ask=true, asks permission and subscribes if needed. */
async function subscription(ask: boolean): Promise<PushSubscription | null> {
  if (!ask && Notification.permission !== "granted") return null;
  const reg = await registration();
  const existing = await reg.pushManager.getSubscription();
  if (existing || !ask) return existing;
  const perm = await Notification.requestPermission();
  if (perm !== "granted") throw new Error(perm === "denied" ? "denied" : "dismissed");
  return reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: keyBytes(PUBLIC_KEY),
  });
}

async function call(action: string, sub: PushSubscription, mediaId?: number) {
  const res = await fetch("/api/push", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, subscription: sub.toJSON(), mediaId }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? "Something went wrong");
  const ids = (body.follows ?? []) as number[];
  saveLocal(ids);
  return ids;
}

let synced: Promise<number[]> | null = null;
/** The server's list for this browser (once per page load); falls back to the local copy. */
export function syncFollows(): Promise<number[]> {
  synced ??= subscription(false)
    .then((sub) => (sub ? call("list", sub) : localFollows()))
    .catch(() => localFollows());
  return synced;
}

export async function follow(mediaId: number, on: boolean): Promise<number[]> {
  const sub = await subscription(on);
  if (!sub) {
    // nothing to unfollow on the server
    const ids = localFollows().filter((id) => id !== mediaId);
    saveLocal(ids);
    return ids;
  }
  synced = null;
  return call(on ? "follow" : "unfollow", sub, mediaId);
}
