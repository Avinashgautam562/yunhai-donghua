import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { getViewer } from "@/lib/supabase/server";

const COOKIE = "yunhai_admin";
const MAX_AGE = 60 * 60 * 12; // 12 hours
// The cookie is only sent to /admin pages (and their server actions), never to the public site.
const PATH = "/admin";
// Bumping this signs out every existing admin session (v1 sessions lasted 7 days on the whole site).
const VERSION = "v2";

/**
 * Optional: Yunhai accounts allowed to use the admin panel (comma-separated emails).
 * When set, the admin password alone isn't enough: the browser must also be signed in to one of these accounts.
 */
export function adminEmails() {
  return (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

/** null when allowed; otherwise why this browser's Yunhai account can't be admin. */
export async function adminAccountProblem(): Promise<string | null> {
  const allowed = adminEmails();
  if (!allowed.length) return null;
  const viewer = await getViewer();
  if (!viewer)
    return "Sign in to your Yunhai admin account first, then enter the admin password.";
  if (!viewer.email || !allowed.includes(viewer.email.toLowerCase()))
    return `${viewer.email ?? "This account"} isn't an admin account. Sign out and sign in with an admin account.`;
  return null;
}

function secret() {
  const s = process.env.ADMIN_SECRET;
  if (!s || s.length < 32)
    throw new Error("ADMIN_SECRET must be set (32+ chars) in .env.local");
  return s;
}

function sign(value: string) {
  return createHmac("sha256", secret()).update(value).digest("base64url");
}

function safeEqual(a: string, b: string) {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

export function checkPassword(input: string) {
  const expected = process.env.ADMIN_PASSWORD;
  if (!expected) throw new Error("ADMIN_PASSWORD must be set in .env.local");
  // Compare HMACs so length differences don't leak.
  return safeEqual(sign(`pw:${input}`), sign(`pw:${expected}`));
}

export async function createSession() {
  const exp = Math.floor(Date.now() / 1000) + MAX_AGE;
  const jar = await cookies();
  jar.set(COOKIE, `${exp}.${sign(`session:${VERSION}:${exp}`)}`, {
    httpOnly: true,
    sameSite: "lax",
    secure:
      process.env.NODE_ENV === "production" &&
      process.env.ADMIN_INSECURE_COOKIE !== "1",
    path: PATH,
    maxAge: MAX_AGE,
  });
}

export async function destroySession() {
  const jar = await cookies();
  jar.delete({ name: COOKIE, path: PATH });
  jar.delete({ name: COOKIE, path: "/" }); // older sessions were set site-wide
}

export async function isAdmin() {
  const raw = (await cookies()).get(COOKIE)?.value;
  if (!raw) return false;
  // admin pages are always rendered per request (they read the clock and live data)
  await connection();
  const [exp, sig] = raw.split(".");
  if (!exp || !sig || Number(exp) < Date.now() / 1000) return false;
  if (!safeEqual(sig, sign(`session:${VERSION}:${exp}`))) return false;
  return (await adminAccountProblem()) === null;
}

/** Call at the top of every admin page and server action. */
export async function requireAdmin() {
  if (!(await isAdmin())) redirect("/admin/login");
}
