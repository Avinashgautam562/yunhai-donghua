-- Yunhai: Yunhai's own show pages (ids 9000001+) move out of import_meta.local_shows onto their seasons
-- (docs/data-model-plan.md, step 7, option A). Run once in Supabase → SQL Editor, BEFORE deploying the code
-- that reads them from here.
--
-- Each own page already has a show and one season (step 2) and an old-page redirect (show_redirects). This adds:
--   seasons.local_id    the page id (9000001+), which stays the page's season key and URL id
--   seasons.local_page  the admin's page details (titles, synopsis, cover, genres, status, planned episodes,
--                       year, the import channel + group name, movedTo, bangumiCheckedAt)
-- and puts the Bangumi link in the columns made for it in 0007:
--   bangumi_id + bangumi_info (the snapshot), bangumi_auto = false when an admin unlinked it.
--
-- import_meta.local_shows is NOT deleted here: it stays as a frozen copy for undo, removed in a later cleanup.
-- Rollback (before anything new is written to the columns):
--   update public.seasons set bangumi_info = null, bangumi_auto = true where local_id is not null;
--   alter table public.seasons drop column if exists local_page, drop column if exists local_id;
-- then redeploy the code that reads import_meta.local_shows.

begin;

alter table public.seasons
  add column if not exists local_id integer unique
    check (local_id is null or (local_id > 9000000 and local_id < 10000000)),
  add column if not exists local_page jsonb
    check (local_page is null or (jsonb_typeof(local_page) = 'object' and pg_column_size(local_page) <= 20000));

-- copy every page that has a season (through its old-page redirect)
with pages as (
  select p as page, (p->>'id')::int as id
  from public.import_meta m, jsonb_array_elements(m.value) p
  where m.key = 'local_shows'
)
update public.seasons se set
  local_id     = pages.id,
  local_page   = pages.page - 'id' - 'bangumi',
  bangumi_id   = case when jsonb_typeof(pages.page->'bangumi') = 'object' then (pages.page->'bangumi'->>'id')::int end,
  bangumi_info = case when jsonb_typeof(pages.page->'bangumi') = 'object' then pages.page->'bangumi' end,
  -- "bangumi": null means an admin unlinked it: never link it automatically again
  bangumi_auto = coalesce(jsonb_typeof(pages.page->'bangumi') <> 'null', true),
  updated_at   = now()
from pages
join public.show_redirects r on r.from_anilist_id = pages.id
where se.id = r.season_id;

-- stop (and undo all of the above) unless every page landed
do $$
declare
  want int := (select coalesce(jsonb_array_length(value), 0) from public.import_meta where key = 'local_shows');
  got  int := (select count(*) from public.seasons where local_id is not null);
begin
  if got <> want then
    raise exception 'local pages: % in import_meta, % copied onto seasons', want, got;
  end if;
end $$;

commit;
