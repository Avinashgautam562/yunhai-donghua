-- Yunhai: our own shows, seasons, episodes and names (docs/data-model-plan.md, step 1).
-- ADDITIVE ONLY: new tables and one nullable column on episode_sources. Nothing reads them yet, so the site is
-- unchanged until later steps. Run once in Supabase → SQL Editor.
--
-- Visitors (anon / authenticated) may read published shows and what belongs to them. Only the server
-- (service_role, the secret key) writes. Automatic grants are off in this project, so every grant is explicit.
--
-- Rollback (nothing depends on these yet):
--   alter table public.episode_sources drop column if exists episode_id;
--   drop table if exists public.slug_redirects, public.show_redirects, public.season_channel_offsets,
--     public.show_aliases, public.episodes, public.seasons, public.shows;

create extension if not exists pg_trgm with schema extensions;

-- One show as people think of it: "Soul Land", "Perfect World".
create table if not exists public.shows (
  id            bigint generated always as identity primary key,
  slug          text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 80),
  title_en      text check (title_en is null or char_length(title_en) <= 300),
  title_zh      text not null check (char_length(title_zh) between 1 and 300),
  title_pinyin  text check (title_pinyin is null or char_length(title_pinyin) <= 300),
  synopsis      text check (synopsis is null or char_length(synopsis) <= 10000),
  poster_url    text check (poster_url is null or (poster_url ~ '^https://' and char_length(poster_url) <= 1000)),
  banner_url    text check (banner_url is null or (banner_url ~ '^https://' and char_length(banner_url) <= 1000)),
  status        text check (status in ('airing', 'finished', 'upcoming', 'hiatus')),
  is_published  boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- A season, arc, film or special of a show. Every outside id is optional.
create table if not exists public.seasons (
  id             bigint generated always as identity primary key,
  show_id        bigint not null references public.shows (id) on delete cascade,
  kind           text not null default 'season' check (kind in ('season', 'arc', 'film', 'special', 'recap')),
  number         integer check (number is null or number > 0),   -- 1, 2, 3… for kind = season
  sort_order     integer not null,                               -- watch order within the show
  title          text check (title is null or char_length(title) <= 300),
  anilist_id     integer unique check (anilist_id is null or anilist_id > 0),
  bangumi_id     integer unique check (bangumi_id is null or bangumi_id > 0),
  tmdb_id        integer check (tmdb_id is null or tmdb_id > 0),
  mal_id         integer check (mal_id is null or mal_id > 0),
  bangumi_auto   boolean not null default true,   -- false: an admin unlinked Bangumi, never re-link automatically
  bangumi_info   jsonb,                           -- display-only snapshot (score, members, studios, genres)
  starts_on      date,
  episode_count  integer check (episode_count is null or episode_count > 0),
  ep_offset      integer not null default 0 check (abs(ep_offset) <= 5000), -- our n = AniList n + ep_offset
  updated_at     timestamptz not null default now()
);
create index if not exists seasons_show on public.seasons (show_id, sort_order);

-- A channel that numbers a season differently (Tencent/iQIYI numbering straight through seasons).
create table if not exists public.season_channel_offsets (
  season_id   bigint not null references public.seasons (id) on delete cascade,
  channel_id  text not null check (char_length(channel_id) between 1 and 40),
  ep_offset   integer not null check (abs(ep_offset) <= 5000),   -- our n = channel's n + ep_offset
  primary key (season_id, channel_id)
);

-- One episode of a season, in OUR numbering.
create table if not exists public.episodes (
  id                 bigint generated always as identity primary key,
  season_id          bigint not null references public.seasons (id) on delete cascade,
  number             integer not null check (number > 0),
  title              text check (title is null or char_length(title) <= 300),
  airs_at            timestamptz,
  airs_at_source     text check (airs_at_source in ('anilist', 'bangumi', 'manual', 'inferred')),
  first_playable_at  timestamptz,
  unique (season_id, number)
);

-- Every name a show is known by: search and the importer's name matching.
create table if not exists public.show_aliases (
  show_id  bigint not null references public.shows (id) on delete cascade,
  alias    text not null check (char_length(alias) between 1 and 300),
  kind     text not null check (kind in ('en', 'zh', 'pinyin', 'romaji', 'abbr', 'other')),
  norm     text generated always as (lower(regexp_replace(alias, '[[:space:][:punct:]]+', '', 'g'))) stored,
  primary key (show_id, alias)
);
create index if not exists show_aliases_trgm on public.show_aliases using gin (norm extensions.gin_trgm_ops);

-- Old /anime/<anilistId> URLs → the season they belong to now (301s), and renamed slugs.
create table if not exists public.show_redirects (
  from_anilist_id  integer primary key check (from_anilist_id > 0),
  season_id        bigint not null references public.seasons (id) on delete cascade
);
create table if not exists public.slug_redirects (
  old_slug  text primary key check (char_length(old_slug) <= 80),
  show_id   bigint not null references public.shows (id) on delete cascade
);

-- The matched videos point at an episode too (filled by the backfill, step 2).
alter table public.episode_sources
  add column if not exists episode_id bigint references public.episodes (id) on delete set null;
create index if not exists episode_sources_episode on public.episode_sources (episode_id);

-- Row Level Security: visitors read published shows and what belongs to them; nobody else writes.
alter table public.shows                  enable row level security;
alter table public.seasons                enable row level security;
alter table public.season_channel_offsets enable row level security;
alter table public.episodes               enable row level security;
alter table public.show_aliases           enable row level security;
alter table public.show_redirects         enable row level security;
alter table public.slug_redirects         enable row level security;

drop policy if exists "read published shows" on public.shows;
create policy "read published shows" on public.shows
  for select to anon, authenticated using (is_published);

drop policy if exists "read seasons of published shows" on public.seasons;
create policy "read seasons of published shows" on public.seasons
  for select to anon, authenticated
  using (exists (select 1 from public.shows s where s.id = show_id and s.is_published));

drop policy if exists "read episodes of published shows" on public.episodes;
create policy "read episodes of published shows" on public.episodes
  for select to anon, authenticated
  using (exists (
    select 1 from public.seasons se join public.shows s on s.id = se.show_id
    where se.id = season_id and s.is_published));

drop policy if exists "read aliases of published shows" on public.show_aliases;
create policy "read aliases of published shows" on public.show_aliases
  for select to anon, authenticated
  using (exists (select 1 from public.shows s where s.id = show_id and s.is_published));

-- season_channel_offsets, show_redirects, slug_redirects: server only (no policies).

revoke all on public.shows, public.seasons, public.season_channel_offsets, public.episodes,
  public.show_aliases, public.show_redirects, public.slug_redirects from anon, authenticated;
grant select on public.shows, public.seasons, public.episodes, public.show_aliases to anon, authenticated;
grant select, insert, update, delete on public.shows, public.seasons, public.season_channel_offsets,
  public.episodes, public.show_aliases, public.show_redirects, public.slug_redirects to service_role;
