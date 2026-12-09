# Turning on user accounts (Supabase)

1. Create a free project at https://supabase.com (any region near your visitors).
2. **Database:** open *SQL Editor → New query*, paste all of `supabase/migrations/0001_accounts.sql`, click *Run*.
3. **Keys:** *Project Settings → Data API* → copy the Project URL; *API Keys* → copy the **publishable** key
   (starts with `sb_publishable_`, or the legacy `anon` key). Paste both into `.env.local`.
   Never paste the `secret` / `service_role` key anywhere in this project.
4. **Allowed sign-in addresses:** *Authentication → URL Configuration*
   - Site URL: `http://localhost:3100` (later: your real domain)
   - Redirect URLs: add `http://localhost:3100/auth/callback` (and later `https://your-domain/auth/callback`)
5. **Email sign-in** works straight away (Supabase's built-in mailer sends only a few emails per hour;
   add your own SMTP under *Authentication → Emails* before launch).
6. **Google sign-in (optional):** create an OAuth client in Google Cloud Console, then enable the Google
   provider under *Authentication → Sign In / Providers* and paste the client ID and secret there.
   Until then, the Google button shows a friendly error and email sign-in still works.
7. Rebuild and restart: `npm run build && npx next start -p 3100`.
   (`NEXT_PUBLIC_*` values are baked in at build time.)

What visitors get: Sign in button in the header, "Add to my list" on every show, history saved after a few
seconds on a show or episode page, a "Continue Watching" row on the homepage, and /me with their list and history.
