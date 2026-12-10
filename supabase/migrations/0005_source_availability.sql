-- Yunhai: what YouTube last reported about each server, filled by the importer and the daily re-check.
-- Additive only: nullable columns, no data changed. RLS policies and grants are unchanged
-- (anon/authenticated already read active rows; service_role already writes).
-- Run once in Supabase → SQL Editor.

alter table public.episode_sources
  add column if not exists made_for_kids  boolean,
  add column if not exists region_allowed text[],      -- only these countries may watch (empty = nowhere)
  add column if not exists region_blocked text[],      -- these countries may not watch
  add column if not exists checked_at     timestamptz, -- last time YouTube was asked
  add column if not exists off_reason     text;        -- set only when the re-check switched the server off

alter table public.episode_sources
  drop constraint if exists episode_sources_off_reason_len;
alter table public.episode_sources
  add constraint episode_sources_off_reason_len
  check (off_reason is null or char_length(off_reason) <= 200);
