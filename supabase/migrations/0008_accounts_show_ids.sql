-- Yunhai: viewers' bookmarks, history and follows also carry the new show and episode ids
-- (docs/data-model-plan.md, step 5). ADDITIVE ONLY: nullable columns, filled by the database itself.
-- Nothing reads them yet; every page still works by page id until step 6. Run once in Supabase → SQL Editor.
--
-- Signed-in writes use the viewer's own login, which can't read show_redirects. So a trigger (running as the
-- table owner) fills the new ids on every insert and on any change to the page id or episode. The app is unchanged.
-- A page that isn't in the shows model yet gets null; re-run the "fill existing rows" part below once it is.
--
-- Rollback (nothing depends on these yet):
--   drop trigger if exists bookmarks_show_ids on public.bookmarks;
--   drop trigger if exists watch_history_show_ids on public.watch_history;
--   drop trigger if exists push_follows_show_ids on public.push_follows;
--   drop trigger if exists push_sent_show_ids on public.push_sent;
--   drop function if exists public.fill_show_id(), public.fill_history_ids(), public.fill_push_sent_episode();
--   alter table public.bookmarks drop column if exists show_id;
--   alter table public.watch_history drop column if exists show_id, drop column if exists episode_id;
--   alter table public.push_follows drop column if exists show_id;
--   alter table public.push_sent drop column if exists episode_id;

alter table public.bookmarks
  add column if not exists show_id bigint references public.shows (id) on delete set null;
alter table public.watch_history
  add column if not exists show_id bigint references public.shows (id) on delete set null,
  add column if not exists episode_id bigint references public.episodes (id) on delete set null;
alter table public.push_follows
  add column if not exists show_id bigint references public.shows (id) on delete set null;
alter table public.push_sent
  add column if not exists episode_id bigint references public.episodes (id) on delete set null;

create index if not exists bookmarks_user_show on public.bookmarks (user_id, show_id);
create index if not exists watch_history_user_show on public.watch_history (user_id, show_id);
create index if not exists push_follows_show on public.push_follows (show_id);
-- An episode is announced once, whichever page id it was announced under.
create unique index if not exists push_sent_one_per_episode on public.push_sent (episode_id);

-- Page id → show (bookmarks, push_follows).
create or replace function public.fill_show_id() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.show_id := (
    select s.show_id from public.show_redirects r join public.seasons s on s.id = r.season_id
    where r.from_anilist_id = new.media_id);
  return new;
end $$;

-- Page id + last episode → show and episode (watch_history).
create or replace function public.fill_history_ids() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.show_id := (
    select s.show_id from public.show_redirects r join public.seasons s on s.id = r.season_id
    where r.from_anilist_id = new.media_id);
  new.episode_id := (
    select e.id from public.show_redirects r join public.episodes e on e.season_id = r.season_id
    where r.from_anilist_id = new.media_id and e.number = new.last_episode);
  return new;
end $$;

-- Page id + episode → episode (push_sent).
create or replace function public.fill_push_sent_episode() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.episode_id := (
    select e.id from public.show_redirects r join public.episodes e on e.season_id = r.season_id
    where r.from_anilist_id = new.media_id and e.number = new.episode);
  return new;
end $$;

-- Triggers only: nobody calls these directly.
revoke all on function public.fill_show_id(), public.fill_history_ids(), public.fill_push_sent_episode()
  from public, anon, authenticated;

drop trigger if exists bookmarks_show_ids on public.bookmarks;
create trigger bookmarks_show_ids before insert or update of media_id on public.bookmarks
  for each row execute function public.fill_show_id();
drop trigger if exists watch_history_show_ids on public.watch_history;
create trigger watch_history_show_ids before insert or update of media_id, last_episode on public.watch_history
  for each row execute function public.fill_history_ids();
drop trigger if exists push_follows_show_ids on public.push_follows;
create trigger push_follows_show_ids before insert or update of media_id on public.push_follows
  for each row execute function public.fill_show_id();
drop trigger if exists push_sent_show_ids on public.push_sent;
create trigger push_sent_show_ids before insert or update of media_id, episode on public.push_sent
  for each row execute function public.fill_push_sent_episode();

-- Fill existing rows (safe to re-run; touches only rows whose ids are missing or out of date).
update public.bookmarks b set show_id = s.show_id
  from public.show_redirects r join public.seasons s on s.id = r.season_id
  where r.from_anilist_id = b.media_id and b.show_id is distinct from s.show_id;
update public.watch_history h set show_id = s.show_id
  from public.show_redirects r join public.seasons s on s.id = r.season_id
  where r.from_anilist_id = h.media_id and h.show_id is distinct from s.show_id;
update public.watch_history h set episode_id = e.id
  from public.show_redirects r join public.episodes e on e.season_id = r.season_id
  where r.from_anilist_id = h.media_id and e.number = h.last_episode and h.episode_id is distinct from e.id;
update public.push_follows f set show_id = s.show_id
  from public.show_redirects r join public.seasons s on s.id = r.season_id
  where r.from_anilist_id = f.media_id and f.show_id is distinct from s.show_id;
update public.push_sent p set episode_id = e.id
  from public.show_redirects r join public.episodes e on e.season_id = r.season_id
  where r.from_anilist_id = p.media_id and e.number = p.episode and p.episode_id is distinct from e.id;
