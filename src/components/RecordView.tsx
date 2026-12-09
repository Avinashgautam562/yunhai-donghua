"use client";

import { useEffect } from "react";
import { recordView } from "@/app/account-actions";
import { recordGuestView } from "@/lib/guest-store";

/**
 * Adds the show (and episode) to history after a few seconds on the page:
 * to the account when signed in, otherwise to this browser (guest history).
 */
export function RecordView({
  mediaId,
  title,
  cover,
  episode = null,
  accounts,
}: {
  mediaId: number;
  title: string;
  cover: string | null;
  episode?: number | null;
  /** Whether Supabase accounts are configured on this site. */
  accounts: boolean;
}) {
  useEffect(() => {
    const show = { mediaId, title, cover };
    const t = setTimeout(
      async () => {
        let saved = false;
        if (accounts) {
          try {
            saved = await recordView(show, episode);
          } catch {
            saved = false;
          }
        }
        if (!saved) recordGuestView(show, episode);
      },
      episode ? 8000 : 4000,
    );
    return () => clearTimeout(t);
  }, [accounts, mediaId, title, cover, episode]);
  return null;
}
