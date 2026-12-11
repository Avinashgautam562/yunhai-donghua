# Yunhai data model: our own shows, seasons and episodes

Status: **plan only, nothing built.** Written 11 Dec 2026 after the external review of 10 Dec.
Nothing here is implemented until it is approved. Every database change is a migration that needs approval first.

## Why

Today every page, URL and table is keyed by an AniList id (`/anime/<anilistId>`, `episode_sources.media_id`,
`bookmarks.media_id`, `push_follows.media_id`, …). That causes the review's problems:

| Problem | Measured 11 Dec 2026 |
|---|---|
| A show AniList lacks can't exist | Worked around with Yunhai's own pages (ids 9000001+ in `import_meta`): 18 so far, and 181 uploads still waiting in review |
| Seasons of one show appear as separate shows | AniList search "soul land" (CN): **33 entries** (31 ONA arcs, 1 film, 1 other), yet all 33 are linked by relations into **one** group |
| Airing shows have no English title | Of 43 airing CN entries checked, **30 have no English title** |
| No schedule data | Of the same 43, **31 have no `nextAiringEpisode`** |
| Episode numbering differs from AniList | Tencent/iQIYI number straight through seasons AniList splits; we keep per-show shifts in `import_meta` by hand |

Scale today: 535 shows with videos (18 of them Yunhai's own), 10,701 rows in `episode_sources`, 34,865 importer
records, 102 learned names, 2 bookmarks, 25 history rows, 1 push follow.

## 1. Tables

All new tables in `public`, Row Level Security on, visitors read published rows only, writes with the secret key
only (same pattern as `episode_sources`). Auto-grant is off on this project, so every table gets explicit grants.

```sql
-- One show as people think of it: "Soul Land", "Perfect World".
create table shows (
  id           bigint generated always as identity primary key,
  slug         text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 80),
  title_en     text,                 -- our display title (editable; AniList's English or romaji to start)
  title_zh     text not null,        -- Chinese title, the most reliable name
  title_pinyin text,                 -- generated from title_zh
  synopsis     text,
  poster_url   text,
  banner_url   text,
  status       text check (status in ('airing','finished','upcoming','hiatus')),
  is_published boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- A season, arc, film or special of a show. External ids are all optional.
create table seasons (
  id           bigint generated always as identity primary key,
  show_id      bigint not null references shows on delete cascade,
  kind         text not null default 'season' check (kind in ('season','arc','film','special','recap')),
  number       integer,              -- 1, 2, 3… for kind = season; null otherwise
  sort_order   integer not null,     -- watch order within the show
  title        text,                 -- e.g. "Season 2", "海神之光"
  anilist_id   integer unique,
  bangumi_id   integer unique,
  tmdb_id      integer,
  mal_id       integer,
  starts_on    date,
  episode_count integer,             -- planned total when known
  ep_offset    integer not null default 0, -- our episode n = AniList episode n + ep_offset (replaces show_settings.offset)
  updated_at   timestamptz not null default now()
);

-- One episode of a season, in OUR numbering.
create table episodes (
  id          bigint generated always as identity primary key,
  season_id   bigint not null references seasons on delete cascade,
  number      integer not null check (number > 0),
  title       text,
  airs_at     timestamptz,           -- China air time: AniList, Bangumi, the admin's schedule, or inferred
  airs_at_source text check (airs_at_source in ('anilist','bangumi','manual','inferred')),
  first_playable_at timestamptz,     -- when the first official video was added (powers "New on Yunhai")
  unique (season_id, number)
);

-- The matched videos: episode_sources keeps its columns and gains episode_id.
alter table episode_sources add column episode_id bigint references episodes on delete set null;

-- Every name a show is known by, for search and for the importer's name matching.
create table show_aliases (
  show_id  bigint not null references shows on delete cascade,
  alias    text not null,
  kind     text not null check (kind in ('en','zh','pinyin','romaji','abbr','other')),
  norm     text generated always as (lower(regexp_replace(alias, '[[:space:][:punct:]]+', '', 'g'))) stored,
  primary key (show_id, alias)
);
create extension if not exists pg_trgm;
create index show_aliases_trgm on show_aliases using gin (norm gin_trgm_ops);

-- Old URLs and moved pages: every id a show was ever reached by.
create table show_redirects (
  from_anilist_id integer primary key,
  season_id       bigint not null references seasons on delete cascade
);
```

Notes:
- `import_names` (name → AniList id) becomes name → `season_id`. The learned per-channel shifts in `import_meta`
  become `seasons.ep_offset` plus a per-channel override (the channel's numbering is what differs, not the show's).
- Yunhai's own pages (9000001+) become ordinary `shows`/`seasons` rows with no `anilist_id`. That's the whole point.
- `bookmarks`, `watch_history` and `push_follows` move from `media_id` to `show_id` (see step 8).
- Show-level facts that AniList knows better (score, studios, characters, genres) are still read from AniList
  through the season's `anilist_id`, cached as today. We store only what we must own.

## 2. URLs

| Page | New URL | Example |
|---|---|---|
| Show | `/donghua/<slug>` | `/donghua/soul-land` |
| Season (when a show has several) | `/donghua/<slug>/<season>` | `/donghua/soul-land/2` or `/donghua/soul-land/hai-shen-zhi-guang` |
| Watch | `/donghua/<slug>/<season>/<episode>` | `/donghua/perfect-world/1/212` |

- **Slugs:** English title in kebab case when there is one, else the pinyin (`xian-ni` for 仙逆), made unique by
  adding a year. The admin can edit a slug; the old one goes into a `slug_redirects` table, so links never break.
- **Old URLs:** `/anime/<anilistId>` and `/anime/<id>/watch/<ep>` answer **301** to the new URL. The lookup goes
  through `seasons.anilist_id`, then `show_redirects`. Proxy already handles `/anime/*` before the page renders
  (Phase 1), so the redirect is a Proxy rule backed by a cached lookup (same pattern as `/api/exists`).
  An id we don't know returns 404, as today.
- **Watch URL with one season:** the season segment is still there (`/1/`), so adding season 2 never moves season 1.
- The sitemap, canonical URLs and JSON-LD switch to the new URLs in the same release. Google follows the 301s.

## 3. Grouping seasons into one show

AniList relations already link the entries: the 33 "soul land" entries form one group through PREQUEL, SEQUEL and
PARENT edges. The plan:

1. For every AniList id we have videos for (535 today), walk PREQUEL / SEQUEL / PARENT edges (ANIME only) to collect
   the connected group, cached. This takes about one AniList request per 50 entries.
2. **Don't merge on relations alone.** SEQUEL also links genuinely different stories: 斗罗大陆 (Soul Land) and
   斗罗大陆2 绝世唐门 (Soul Land 2) are one franchise but two shows people search for separately. A group is split
   where the Chinese title root changes (`斗罗大陆` vs `斗罗大陆2`/`绝世唐门`). Every proposed group is then
   **reviewed in the admin panel** before it's written: show, seasons in order, kinds (season/arc/film/special).
3. Seasons are ordered by start date. Kind comes from AniList format plus the title: MOVIE becomes film, 番外/特别篇 become special,
   精编版 becomes recap, and AniList's split arcs (Soul Land's 31) become `arc` under one season. The display then shows
   "Soul Land · 260 episodes", with arcs as chapter markers instead of 31 cards.
4. SIDE_STORY, SPIN_OFF and ALTERNATIVE edges are **not** merged. They show up as "related" links on the show page.
5. New AniList entries (a new season appears) are attached by the weekly job when a PREQUEL edge points at a
   season we already have, and queued for review when the title root differs.

## 4. Search over our own names

Aliases come from AniList (english, romaji, native, synonyms), Bangumi (`name`, `name_cn`, `infobox` aliases), the
importer's names from YouTube titles, generated pinyin and initials (`btth`, `dpcq`), and admin additions.

```sql
-- "perfect world" → the show, airing season first
select s.id, s.slug, max(similarity(a.norm, $1)) as score
from show_aliases a join shows s on s.id = a.show_id and s.is_published
where a.norm % $1 or a.norm like $1 || '%'
group by s.id
order by score desc,
         (s.status = 'airing') desc,      -- the season that is airing now first
         s.updated_at desc
limit 20;
```

- One query and no AniList call, so it's fast, and it covers shows AniList doesn't list.
- `pg_trgm` handles typos and partial names in Latin script (English, pinyin, abbreviations).
- **Chinese needs a check first:** `pg_trgm` builds grams from characters the database locale calls alphanumeric,
  and under some locales it skips CJK entirely. Before building, test `show_trgm('完美世界')` on our database. If it
  comes back empty, Chinese names use a plain substring match (`alias like '%' || $1 || '%'`) instead. The alias
  table is small (a few thousand rows), so that's fast without an index. Two-character names like 仙逆 work either way.
- The Postgres call goes behind a cached server function; suggestions and the Browse page both use it. AniList
  search stays as a fallback for shows we haven't imported, until the catalogue covers them.

## 5. Bangumi as the second source

`POST https://api.bgm.tv/v0/search/subjects` with `{"keyword": …, "filter": {"type": [2], "meta_tags": ["中国"]}}`,
no key, descriptive User-Agent (`Yunhai/1.0 (+https://yunhai-donghua.vercel.app)`). Checked 11 Dec: "完美世界"
returns 13 subjects, one per season (第二季, 第三季…), with `date`, `eps` and `platform`. `name_cn` is sometimes empty,
so `name` (Chinese) is the key.

- **When:** only for importer groups AniList can't match (today these become "Make Yunhai page"), and to fill air
  dates for seasons AniList has no schedule for.
- **Match to AniList:** same season if the native title matches after normalising (strip spaces, 第N季 ↔ N,
  full-width digits) **and** start dates are within 14 days. Otherwise it's a Bangumi-only season.
- **Group:** a Bangumi season joins an existing show through the title root (`完美世界 第四季` → 完美世界), queued
  for review like AniList groups.
- **Etiquette:** cached for a day per subject; no bulk crawl; at most a few requests per import run.
- **What Bangumi doesn't give:** English titles. Those come from AniList when matched, else from the official
  channel's own English upload title (the importer already reads it), else the admin.

## 6. YouTube

Already done: the importer reads each official channel's uploads playlist (`UU…`) with `playlistItems.list`
(1 quota unit per 50 videos), then `videos.list` for details (1 unit per 50). It never calls `search.list`.
WebSub alerts cover new uploads between daily runs. The daily cost is a handful of units out of 10,000.

What changes with the new tables:
- A matched upload links to `episodes.id` (through the season's numbering) instead of `media_id`/`episode`.
- `episodes.first_playable_at` is set when the first video for an episode is saved. "New on Yunhai" and the bell
  read it, instead of joining `import_items` and `episode_sources` as they do today.
- Adding a channel stays a code change in `channels.ts` (official channels only, reviewed one by one).

## 7. Weekly schedule from our own data

For a season with no AniList or Bangumi air times (31 of 43 airing entries checked):
1. Use the official uploads: the last 4+ episodes' publish times give a weekday, a time and an interval (weekly, or
   twice weekly). The admin's manual schedule (`show_settings.schedule` today) stays as the override.
2. Store each predicted air time as `episodes.airs_at` with `airs_at_source = 'inferred'`. Replace it when a
   real time arrives (AniList, Bangumi or manual).
3. The homepage schedule and "Coming to Yunhai" read `episodes`. Inferred times are marked "about" in the UI.
4. Stop predicting after 2 missed weeks (a break or the season ended) until a new upload appears.

## 8. Migration steps, what could break, rollback

Each step is its own migration plus deploy, approved separately. Old tables and `/anime/*` keep working until step 6.

1. **Create tables** (`shows`, `seasons`, `episodes`, `show_aliases`, `show_redirects`, `slug_redirects`,
   `episode_sources.episode_id`). This adds only, so nothing reads them yet. *Rollback:* drop the new tables and column.
2. **Backfill (script, dry run first):** group the 535 AniList ids into shows (section 3), write proposals, review
   them in a new admin screen, then write `shows`/`seasons`. Generate `episodes` from `episode_sources` +
   AniList episode counts, set `episode_sources.episode_id`, import aliases. *Check:* every active
   `episode_sources` row has an `episode_id`; per-show episode counts match today's pages. *Rollback:* truncate the
   new tables.
3. **Dual write:** the importer and admin write both `media_id`/`episode` and `episode_id`. *Rollback:* revert the
   deploy; old columns are still complete.
4. **New pages live in parallel** at `/donghua/...`, noindex, for checking side by side. *Rollback:* remove the routes.
5. **Accounts and guests:** migrate `bookmarks`, `watch_history`, `push_follows` to `show_id`, mapping through
   `seasons.anilist_id`. Guest data in localStorage (`yunhai:*:v1`, keyed by AniList id) is translated on the
   browser's next visit through a small `/api/id-map` lookup; keys go to `v2`. *Rollback:* the old columns stay
   until step 7, so revert the deploy.
6. **Switch:** `/donghua/...` indexed; `/anime/*` → 301; sitemap, canonical URLs and JSON-LD on the new URLs;
   search on `show_aliases`. *Rollback:* revert the deploy (the 301s disappear and old pages come back).
7. **Clean up, a few weeks later:** drop `episode_sources.media_id`/`episode` after the dual-write period, move
   Yunhai's own pages out of `import_meta`. This is the only step that can't be undone by a deploy, so a database
   backup is taken first.

**What could break**
- *Wrong grouping:* a merge of two different shows, or a split of one. Mitigated by the admin review in step 2 and by
  keeping `seasons.anilist_id` so any season can be moved to another show without touching videos.
- *Search ranking:* the first results can change. Compare the top 5 for ~50 real queries before step 6 (from the
  search box logs if we keep them; else a fixed list such as "btth", "xian ni", "perfect world", "仙逆").
- *SEO:* a short dip while Google follows the 301s. Mitigation: one release, with every old URL redirecting to its exact new one.
- *Push notifications:* `push_sent` is keyed `(media_id, episode)`; it moves to `episode_id` in step 5, or users
  could get a repeat notification for the latest episode.
- *Free plan limits:* the new tables add an estimated ~15k episode rows and a few thousand aliases, well within
  Supabase Free.

## Decisions for you

1. URL prefix: `/donghua/<slug>` (proposed) or keep `/anime/<slug>`?
2. Soul Land 1 and Soul Land 2: separate shows (proposed), or one show with two "parts"?
3. AniList's split arcs (Soul Land's 31): arcs inside one season (proposed), or seasons of their own?
4. Order of work: tables, backfill and admin review first (proposed), or Bangumi first to cover the 181 waiting uploads?
