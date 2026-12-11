-- Yunhai: a copy of AniList's answers, so pages don't depend on AniList answering every new server instance.
-- ADDITIVE ONLY: one new table. Run once in Supabase → SQL Editor.
--
-- The server reads a copy here first; a copy younger than 6 hours is used as is, an older one is refreshed from
-- AniList and, if AniList refuses, used anyway. Keys: 'media:<id>' (a show page), 'batch:<id>' (a show in lists),
-- 'country:<id>' (AniList's country of origin, for real 404s), 'home' (homepage lists), 'catalogue' (shows on Yunhai).
--
-- Only the server (service_role, the secret key) reads or writes it. Automatic grants are off in this project.
--
-- Rollback (the site falls back to asking AniList, as before):
--   drop table if exists public.anilist_cache;

create table if not exists public.anilist_cache (
  key         text primary key check (char_length(key) between 1 and 100),
  data        jsonb,
  fetched_at  timestamptz not null default now()
);

alter table public.anilist_cache enable row level security;

revoke all on public.anilist_cache from anon, authenticated;
grant select, insert, update, delete on public.anilist_cache to service_role;
