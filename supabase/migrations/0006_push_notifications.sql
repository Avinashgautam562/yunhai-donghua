-- Yunhai: "Notify me" browser notifications for new episodes.
-- A browser's push subscription (no account needed) and the shows it follows. Only the server
-- (service_role) reads or writes these tables: there are no policies for anon/authenticated.
-- Run once in Supabase → SQL Editor.

create table if not exists public.push_subscriptions (
  id           uuid primary key default gen_random_uuid(),
  endpoint     text not null unique check (char_length(endpoint) between 20 and 1000),
  p256dh       text not null check (char_length(p256dh) between 20 and 200),
  auth         text not null check (char_length(auth) between 10 and 100),
  created_at   timestamptz not null default now(),
  last_sent_at timestamptz
);

create table if not exists public.push_follows (
  subscription_id uuid not null references public.push_subscriptions(id) on delete cascade,
  media_id        integer not null check (media_id > 0),
  created_at      timestamptz not null default now(),
  primary key (subscription_id, media_id)
);
create index if not exists push_follows_media on public.push_follows (media_id);

-- one notification per show episode, however many import runs add it
create table if not exists public.push_sent (
  media_id   integer not null,
  episode    integer not null,
  sent_at    timestamptz not null default now(),
  recipients integer not null default 0,
  primary key (media_id, episode)
);

alter table public.push_subscriptions enable row level security;
alter table public.push_follows enable row level security;
alter table public.push_sent enable row level security;

-- automatic grants are off in this project: grant the server role explicitly, nobody else
revoke all on public.push_subscriptions, public.push_follows, public.push_sent from anon, authenticated;
grant select, insert, update, delete on public.push_subscriptions, public.push_follows, public.push_sent to service_role;
