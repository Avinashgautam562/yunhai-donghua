"use client";

import { useEffect, useState } from "react";
import { useHydrated } from "@/lib/guest-store";
import {
  follow,
  localFollows,
  pushSupport,
  syncFollows,
  type PushSupport,
} from "@/lib/push-client";

function Bell({ on }: { on: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-4 w-4"
      fill={on ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden
    >
      <path
        d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8M10.3 21a1.9 1.9 0 0 0 3.4 0"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** "Notify me when a new episode is out": a browser notification per new episode of this show. */
export function NotifyButton({ mediaId }: { mediaId: number }) {
  const hydrated = useHydrated();
  const [support, setSupport] = useState<PushSupport | null>(null);
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  useEffect(() => {
    let live = true;
    syncFollows().then((ids) => live && setOn(ids.includes(mediaId)));
    return () => {
      live = false;
    };
  }, [mediaId]);

  if (!hydrated) return null;
  const sup = support ?? pushSupport();
  if (sup === "off" || sup === "unsupported") return null;
  const following = on ?? localFollows().includes(mediaId);

  async function toggle() {
    setBusy(true);
    setNote("");
    try {
      const ids = await follow(mediaId, !following);
      setOn(ids.includes(mediaId));
      if (!following) setNote("You'll get a notification when the next episode is on Yunhai.");
    } catch (e) {
      const msg = e instanceof Error ? e.message : "";
      if (msg === "denied") setSupport("denied");
      else if (msg === "dismissed") setNote("Allow notifications when your browser asks, to get them.");
      else setNote(msg || "Couldn't change that. Try again.");
    } finally {
      setBusy(false);
    }
  }

  if (sup === "ios-install")
    return (
      <p className="text-center text-xs text-mist/55">
        🔔 To get new-episode alerts on iPhone or iPad, add Yunhai to your Home Screen (Share → Add to
        Home Screen) and open it from there.
      </p>
    );
  if (sup === "denied")
    return (
      <p className="text-center text-xs text-mist/55">
        🔔 Notifications are blocked for this site. Allow them in your browser&apos;s site settings to
        get new-episode alerts.
      </p>
    );
  return (
    <div className="space-y-1">
      <button
        onClick={toggle}
        disabled={busy}
        aria-pressed={following}
        className={`cut-corner-sm flex w-full items-center justify-center gap-2 border py-2.5 text-sm font-semibold transition disabled:opacity-60 ${
          following
            ? "border-jade/50 bg-jade/15 text-jade hover:bg-jade/25"
            : "border-white/15 bg-white/[0.05] text-white hover:bg-white/10"
        }`}
      >
        <Bell on={following} />
        {busy ? "…" : following ? "Notifying you of new episodes" : "Notify me of new episodes"}
      </button>
      {note && <p className="text-center text-xs text-mist/55">{note}</p>}
    </div>
  );
}
