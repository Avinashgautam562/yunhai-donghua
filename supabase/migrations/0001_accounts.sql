-- Yunhai: user bookmarks and watch history.
-- Run once in Supabase → SQL Editor (or `supabase db push`).
-- Row Level Security makes every row readable/writable only by the user who owns it.

create table if not exists public.bookmarks (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  media_id   integer not null check (media_id > 0),
  title      text not null check (char_length(title) between 1 and 300),
  cover      text check (cover is null or char_length(cover) <= 500),
  created_at timestamptz not null default now(),
  primary key (user_id, media_id)
);

create table if not exists public.watch_history (
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  media_id     integer not null check (media_id > 0),
  title        text not null check (char_length(title) between 1 and 300),
  cover        text check (cover is null or char_length(cover) <= 500),
  last_episode integer check (last_episode is null or last_episode > 0),
  updated_at   timestamptz not null default now(),
  primary key (user_id, media_id)
);

create index if not exists bookmarks_user_created_idx on public.bookmarks (user_id, created_at desc);
create index if not exists watch_history_user_updated_idx on public.watch_history (user_id, updated_at desc);

alter table public.bookmarks enable row level security;
alter table public.watch_history enable row level security;

-- bookmarks: own rows only
drop policy if exists "bookmarks: read own" on public.bookmarks;
create policy "bookmarks: read own" on public.bookmarks
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "bookmarks: add own" on public.bookmarks;
create policy "bookmarks: add own" on public.bookmarks
  for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "bookmarks: remove own" on public.bookmarks;
create policy "bookmarks: remove own" on public.bookmarks
  for delete to authenticated using ((select auth.uid()) = user_id);

-- watch_history: own rows only
drop policy if exists "history: read own" on public.watch_history;
create policy "history: read own" on public.watch_history
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "history: add own" on public.watch_history;
create policy "history: add own" on public.watch_history
  for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "history: update own" on public.watch_history;
create policy "history: update own" on public.watch_history
  for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "history: remove own" on public.watch_history;
create policy "history: remove own" on public.watch_history
  for delete to authenticated using ((select auth.uid()) = user_id);

-- Only signed-in users touch these tables; anonymous visitors get nothing.
revoke all on public.bookmarks, public.watch_history from anon;
grant select, insert, delete on public.bookmarks to authenticated;
grant select, insert, update, delete on public.watch_history to authenticated;
