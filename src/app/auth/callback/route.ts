import { NextResponse, type NextRequest } from "next/server";
import { accountsEnabled, createClient } from "@/lib/supabase/server";
import { safeNext } from "@/lib/next-path";

/** Email links and Google both land here with ?code=… to finish signing in. */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const next = safeNext(searchParams.get("next"));
  const code = searchParams.get("code");

  if (accountsEnabled && code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(next, origin));
  }
  return NextResponse.redirect(
    new URL(`/login?error=link&next=${encodeURIComponent(next)}`, origin),
  );
}
