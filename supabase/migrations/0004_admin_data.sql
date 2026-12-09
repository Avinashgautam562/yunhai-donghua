-- Yunhai: admin settings and the YouTube import record, moved from data/*.json into the database
-- (needed for hosts with a read-only disk such as Vercel).
-- Only the server's secret key (service_role) touches these tables; visitors never read them directly.

create table if not exists public.show_settings (
  media_id   integer primary key check (media_id > 0),
  schedule   jsonb,                 -- { anchorEpisode, anchorAt, intervalDays }
  "offset"   integer check ("offset" is null or abs("offset") <= 5000),
  tracked    boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists public.import_items (
  video_id     text primary key check (char_length(video_id) between 1 and 20),
  channel_id   text not null,
  title        text not null,
  published_at timestamptz,
  status       text not null check (status in ('added','pending','waiting','skipped','rejected')),
  reason       text,
  name         text,
  episode      integer,
  language     text,
  media_id     integer,
  show_title   text,
  updated_at   timestamptz not null default now()
);
create index if not exists import_items_status_idx on public.import_items (status);

create table if not exists public.import_names (
  name_key text primary key,
  media_id integer               -- null = "never import this name"
);

create table if not exists public.import_meta (
  key   text primary key,         -- 'fully_imported', 'runs'
  value jsonb not null
);

alter table public.show_settings enable row level security;
alter table public.import_items  enable row level security;
alter table public.import_names  enable row level security;
alter table public.import_meta   enable row level security;
-- no policies: anon / authenticated get nothing

revoke all on public.show_settings, public.import_items, public.import_names, public.import_meta from anon, authenticated;
grant select, insert, update, delete on public.show_settings, public.import_items, public.import_names, public.import_meta to service_role;
