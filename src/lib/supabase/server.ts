import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { cacheLife } from "next/cache";

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const KEY =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

/** Accounts are optional: until the keys are in .env.local the site runs without them. */
export const accountsEnabled = Boolean(URL && KEY);

/** A fresh client per request (never share across requests). */
export async function createClient() {
  if (!URL || !KEY) throw new Error("Supabase is not configured");
  const jar = await cookies();
  // the Supabase client reads the clock (session expiry): mark this as request-time work
  await connection();
  return createServerClient(URL, KEY, {
    cookies: {
      getAll: () => jar.getAll(),
      setAll(toSet) {
        try {
          for (const { name, value, options } of toSet)
            jar.set(name, value, options);
        } catch {
          // Called from a Server Component, where cookies are read-only.
          // The proxy refreshes the session, so this is safe to ignore.
        }
      },
    },
  });
}

export type ProfileAvatar = { id: number; name: string; image: string };
export type Viewer = {
  id: string;
  email: string | null;
  name: string | null;
  /** Picture shown in the header: the chosen donghua avatar, else the sign-in provider's photo. */
  avatar: string | null;
  /** The donghua character picked on the profile page, if any. */
  character: ProfileAvatar | null;
  /** Photo from the sign-in provider (e.g. Google), if any. May fail to load. */
  photo: string | null;
};

function readCharacter(v: unknown): ProfileAvatar | null {
  if (!v || typeof v !== "object") return null;
  const a = v as Record<string, unknown>;
  return typeof a.id === "number" &&
    typeof a.name === "string" &&
    typeof a.image === "string" &&
    a.image.startsWith("https://s4.anilist.co/")
    ? { id: a.id, name: a.name, image: a.image }
    : null;
}

/** The signed-in user, verified (JWT signature checked), or null. */
export async function getViewer(): Promise<Viewer | null> {
  if (!accountsEnabled) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims?.sub) return null;
  const c = data.claims as Record<string, unknown> & { sub: string };
  const meta = (c.user_metadata ?? {}) as Record<string, unknown>;
  const character = readCharacter(meta.yunhai_avatar);
  const str = (k: string) =>
    typeof meta[k] === "string" && (meta[k] as string).trim()
      ? (meta[k] as string)
      : null;
  return {
    id: c.sub,
    email: typeof c.email === "string" ? c.email : null,
    // yunhai_* keys are ours; Google rewrites full_name/avatar_url on each sign-in, so never store choices there.
    name: str("yunhai_name") ?? str("full_name") ?? str("name"),
    avatar: character?.image ?? str("avatar_url"),
    character,
    photo: str("avatar_url") ?? str("picture"),
  };
}

/** Which sign-in methods are switched on in the Supabase dashboard (public endpoint, checked hourly). */
export async function getAuthProviders(): Promise<{
  google: boolean;
  email: boolean;
}> {
  "use cache";
  cacheLife("hours");
  if (!URL || !KEY) return { google: false, email: false };
  try {
    const res = await fetch(`${URL}/auth/v1/settings`, {
      headers: { apikey: KEY },
    });
    const json = (await res.json()) as { external?: Record<string, boolean> };
    return {
      google: Boolean(json.external?.google),
      email: json.external?.email !== false,
    };
  } catch {
    return { google: false, email: true };
  }
}
