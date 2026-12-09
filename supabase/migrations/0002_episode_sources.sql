-- Yunhai: video servers for each episode (YouTube, Dailymotion, Rumble, OK.ru, self-hosted HLS/MP4).
-- Run once in Supabase → SQL Editor.
-- Episodes themselves come from AniList; this table only lists where an episode can be played.
-- Anyone can read ACTIVE sources. Only the server (secret key, used by the admin panel) can write.

create table if not exists public.episode_sources (
  id           uuid primary key default gen_random_uuid(),
  media_id     integer not null check (media_id > 0),          -- AniList show id
  episode      integer not null check (episode > 0),           -- episode number as shown on Yunhai
  provider     text not null check (provider in ('youtube', 'dailymotion', 'rumble', 'okru', 'hls', 'mp4')),
  video_id     text not null check (char_length(video_id) between 1 and 500),  -- provider's id (HLS/MP4: the file URL)
  embed_url    text not null check (embed_url ~ '^https://' and char_length(embed_url) <= 1000),
  label        text check (label is null or char_length(label) <= 40),        -- e.g. "Server 1"
  language     text not null default 'Chinese · English sub' check (char_length(language) between 1 and 40),
  quality      text check (quality is null or char_length(quality) <= 20),    -- e.g. "1080p"
  is_active    boolean not null default true,
  is_default   boolean not null default false,
  sort_order   integer not null default 0,
  -- what the provider reported when the source was added (shown to admins and viewers)
  title        text check (title is null or char_length(title) <= 300),
  uploader     text check (uploader is null or char_length(uploader) <= 200),
  uploader_url text check (uploader_url is null or char_length(uploader_url) <= 500),
  thumbnail    text check (thumbnail is null or char_length(thumbnail) <= 1000),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (media_id, episode, provider, video_id)
);

-- at most one default server per episode
create unique index if not exists episode_sources_one_default
  on public.episode_sources (media_id, episode) where is_default;
create index if not exists episode_sources_lookup
  on public.episode_sources (media_id, episode, sort_order);

alter table public.episode_sources enable row level security;

drop policy if exists "anyone reads active sources" on public.episode_sources;
create policy "anyone reads active sources" on public.episode_sources
  for select to anon, authenticated using (is_active);

-- "Grant API access to new tables" is off in this project, so grant explicitly.
revoke all on public.episode_sources from anon, authenticated;
grant select on public.episode_sources to anon, authenticated;
grant select, insert, update, delete on public.episode_sources to service_role;
