"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import {
  accountsEnabled,
  createClient,
  getAuthProviders,
  getViewer,
} from "@/lib/supabase/server";
import { safeNext } from "@/lib/next-path";
import { adminEmails, destroySession } from "@/lib/auth";
import { adminDb, sourcesAdminEnabled } from "@/lib/sources";
import { getAvatarCatalog } from "@/lib/anilist";

export type AuthState = { ok?: string; error?: string } | null;

async function siteOrigin() {
  if (process.env.NEXT_PUBLIC_SITE_URL)
    return process.env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, "");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto =
    h.get("x-forwarded-proto") ??
    (host?.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

export async function sendMagicLink(
  _: AuthState,
  form: FormData,
): Promise<AuthState> {
  if (!accountsEnabled) return { error: "Accounts aren't set up yet." };
  const email = String(form.get("email") ?? "")
    .trim()
    .toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254)
    return { error: "Enter a valid email address." };
  const next = safeNext(form.get("next"));

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: {
      emailRedirectTo: `${await siteOrigin()}/auth/callback?next=${encodeURIComponent(next)}`,
    },
  });
  if (error) {
    return {
      error:
        error.status === 429
          ? "Too many emails. Wait a minute and try again."
          : "Couldn't send the email. Try again.",
    };
  }
  return { ok: `Check ${email} for a sign-in link.` };
}

export async function signInWithGoogle(form: FormData) {
  if (!accountsEnabled) redirect("/login");
  const next = safeNext(form.get("next"));
  if (!(await getAuthProviders()).google)
    redirect(`/login?error=google&next=${encodeURIComponent(next)}`);
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: `${await siteOrigin()}/auth/callback?next=${encodeURIComponent(next)}`,
    },
  });
  if (error || !data.url)
    redirect(`/login?error=google&next=${encodeURIComponent(next)}`);
  redirect(data.url);
}

export async function signOut() {
  // shared computers: leaving your account also leaves admin mode
  await destroySession();
  if (accountsEnabled) await (await createClient()).auth.signOut();
  redirect("/");
}

// ---- bookmarks & history -------------------------------------------------

type ShowRef = { mediaId: number; title: string; cover: string | null };

function clean(show: ShowRef) {
  const mediaId = Number(show.mediaId);
  if (!Number.isInteger(mediaId) || mediaId <= 0) throw new Error("Bad show");
  const title = String(show.title ?? "").slice(0, 300) || "Untitled";
  const cover =
    typeof show.cover === "string" &&
    show.cover.startsWith("https://s4.anilist.co/")
      ? show.cover.slice(0, 500)
      : null;
  return { media_id: mediaId, title, cover };
}

/** Returns the new state, or null when the visitor isn't signed in. */
export async function setBookmark(
  show: ShowRef,
  on: boolean,
): Promise<boolean | null> {
  const viewer = await getViewer();
  if (!viewer) return null;
  const row = clean(show);
  const supabase = await createClient();
  if (on) {
    const { error } = await supabase
      .from("bookmarks")
      .upsert(row, { onConflict: "user_id,media_id", ignoreDuplicates: true });
    if (error) throw new Error("Couldn't save bookmark");
  } else {
    const { error } = await supabase
      .from("bookmarks")
      .delete()
      .eq("media_id", row.media_id);
    if (error) throw new Error("Couldn't remove bookmark");
  }
  return on;
}

/** Called from the browser after a show or episode page has been open a few seconds. */
/** Returns false when the visitor isn't signed in, so the browser keeps it as guest history instead. */
export async function recordView(
  show: ShowRef,
  episode: number | null,
): Promise<boolean> {
  const viewer = await getViewer();
  if (!viewer) return false;
  const row: Record<string, unknown> = {
    ...clean(show),
    updated_at: new Date().toISOString(),
  };
  if (episode !== null && Number.isInteger(episode) && episode > 0)
    row.last_episode = episode;
  const supabase = await createClient();
  await supabase
    .from("watch_history")
    .upsert(row, { onConflict: "user_id,media_id" });
  return true;
}

type GuestPayload = {
  bookmarks: {
    media_id: number;
    title: string;
    cover: string | null;
    created_at: string;
  }[];
  history: {
    media_id: number;
    title: string;
    cover: string | null;
    last_episode: number | null;
    updated_at: string;
  }[];
};

const isoOrNow = (v: unknown) => {
  const t = typeof v === "string" ? Date.parse(v) : NaN;
  return Number.isFinite(t) && t <= Date.now() + 60_000
    ? new Date(t).toISOString()
    : new Date().toISOString();
};

/** Merge lists into the account: guest data after sign-in, or an imported backup file. Newer history wins. */
export async function importGuestData(data: GuestPayload): Promise<boolean> {
  const viewer = await getViewer();
  if (!viewer) return false;
  const supabase = await createClient();

  const bookmarks = (Array.isArray(data?.bookmarks) ? data.bookmarks : [])
    .slice(0, 500)
    .flatMap((b) => {
      try {
        return [
          {
            ...clean({ mediaId: b.media_id, title: b.title, cover: b.cover }),
            created_at: isoOrNow(b.created_at),
          },
        ];
      } catch {
        return [];
      }
    });
  if (bookmarks.length) {
    const { error } = await supabase.from("bookmarks").upsert(bookmarks, {
      onConflict: "user_id,media_id",
      ignoreDuplicates: true,
    });
    if (error) return false;
  }

  const history = (Array.isArray(data?.history) ? data.history : [])
    .slice(0, 500)
    .flatMap((h) => {
      try {
        const ep = Number(h.last_episode);
        return [
          {
            ...clean({ mediaId: h.media_id, title: h.title, cover: h.cover }),
            last_episode: Number.isInteger(ep) && ep > 0 ? ep : null,
            updated_at: isoOrNow(h.updated_at),
          },
        ];
      } catch {
        return [];
      }
    });
  if (history.length) {
    const { data: existing } = await supabase
      .from("watch_history")
      .select("media_id,updated_at")
      .in(
        "media_id",
        history.map((h) => h.media_id),
      );
    const serverTime = new Map(
      (existing ?? []).map((r) => [
        r.media_id as number,
        Date.parse(r.updated_at as string),
      ]),
    );
    const newer = history.filter(
      (h) => !(serverTime.get(h.media_id)! >= Date.parse(h.updated_at)),
    );
    if (newer.length) {
      const { error } = await supabase
        .from("watch_history")
        .upsert(newer, { onConflict: "user_id,media_id" });
      if (error) return false;
    }
  }
  return true;
}

export async function removeHistory(form: FormData) {
  const viewer = await getViewer();
  if (!viewer) redirect("/login");
  const supabase = await createClient();
  await supabase
    .from("watch_history")
    .delete()
    .eq("media_id", Number(form.get("mediaId")));
  refresh();
}

export async function clearHistory() {
  const viewer = await getViewer();
  if (!viewer) redirect("/login");
  const supabase = await createClient();
  await supabase.from("watch_history").delete().eq("user_id", viewer.id);
  refresh();
}

export async function removeBookmark(form: FormData) {
  const viewer = await getViewer();
  if (!viewer) redirect("/login");
  const supabase = await createClient();
  await supabase
    .from("bookmarks")
    .delete()
    .eq("media_id", Number(form.get("mediaId")));
  refresh();
}

// ---- profile ---------------------------------------------------------------

/**
 * Saves profile choices in the account's own metadata (no database table needed).
 * Then refreshes the session so the new name/avatar are in the login token straight away.
 */
async function saveProfileMeta(data: Record<string, unknown>) {
  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ data });
  if (error) return false;
  await supabase.auth.refreshSession();
  refresh();
  return true;
}

/** Set (or clear, with null) the donghua character avatar. Only characters from our catalog are accepted. */
export async function saveAvatar(characterId: number | null): Promise<boolean> {
  const viewer = await getViewer();
  if (!viewer) return false;
  if (characterId === null) return saveProfileMeta({ yunhai_avatar: null });
  const catalog = await getAvatarCatalog();
  const pick = catalog
    .flatMap((g) => g.characters)
    .find((c) => c.id === Number(characterId));
  if (!pick) return false;
  return saveProfileMeta({
    yunhai_avatar: { id: pick.id, name: pick.name, image: pick.image },
  });
}

export type NameState = { ok?: boolean; error?: string } | null;

export async function saveName(
  _: NameState,
  form: FormData,
): Promise<NameState> {
  const viewer = await getViewer();
  if (!viewer) return { error: "Please sign in again." };
  const name = String(form.get("name") ?? "")
    .replace(/\s+/g, " ")
    .trim();
  if (name.length > 40) return { error: "Keep it under 40 characters." };
  return (await saveProfileMeta({ yunhai_name: name || null }))
    ? { ok: true }
    : { error: "Couldn't save. Try again." };
}

/** Everything the signed-in viewer has saved, for the "Export" button. */
export async function exportMyData() {
  const viewer = await getViewer();
  if (!viewer) return null;
  const supabase = await createClient();
  const [bm, hist] = await Promise.all([
    supabase
      .from("bookmarks")
      .select("media_id,title,cover,created_at")
      .order("created_at", { ascending: false }),
    supabase
      .from("watch_history")
      .select("media_id,title,cover,last_episode,updated_at")
      .order("updated_at", { ascending: false }),
  ]);
  return {
    profile: { name: viewer.name, avatar: viewer.character },
    bookmarks: (bm.data ?? []) as GuestPayload["bookmarks"],
    history: (hist.data ?? []) as GuestPayload["history"],
  };
}

export type DeleteAccountState = { error?: string } | null;

/** Self-service account deletion (Profile → Delete account). Bookmarks and history go with it. */
export async function deleteMyAccount(
  _: DeleteAccountState,
  form: FormData,
): Promise<DeleteAccountState> {
  const viewer = await getViewer();
  if (!viewer) return { error: "You're not signed in." };
  if (
    String(form.get("confirm") ?? "")
      .trim()
      .toUpperCase() !== "DELETE"
  )
    return { error: "Type DELETE to confirm." };
  if (viewer.email && adminEmails().includes(viewer.email.toLowerCase()))
    return {
      error:
        "This is an admin account. Remove it from ADMIN_EMAILS first if you really want to delete it.",
    };
  if (!sourcesAdminEnabled)
    return { error: "Account deletion isn't set up on this server yet." };
  const { error } = await adminDb().auth.admin.deleteUser(viewer.id); // rows cascade (on delete cascade)
  if (error)
    return { error: "Couldn't delete the account right now. Try again later." };
  await (await createClient()).auth.signOut().catch(() => {});
  await destroySession();
  redirect("/?account=deleted");
}
