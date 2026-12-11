# Yunhai data model: our own shows, seasons and episodes

Status: **plan only, nothing built** (apart from the Bangumi links in section 5, merged separately). Written 11 Dec 2026
after the external review of 10 Dec; section 5 updated the same day after merging `0de03a1`.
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

### Already built (commit `0de03a1`, merged 11 Dec 2026)

Yunhai's own pages (the 18 shows AniList doesn't list) can already be linked to a Bangumi subject:
- **Client:** `src/lib/bangumi.ts` calls Bangumi's public v0 API (no key) with Yunhai's own User-Agent. It sends one
  request at a time, about 300 ms apart, and retries on 429 and 5xx.
- **Matching:** `findBangumiMatch` links only when the match is clear: a Chinese work (Bangumi's region tags, else a
  Han name with no kana) whose name is exactly the page's Chinese name after `normName` (spaces, punctuation and
  第二季 vs 2 ignored). If two subjects match, the year decides; if it still can't, nothing is linked.
- **Storage:** a `BangumiInfo` snapshot on the page in `import_meta.local_shows` (poster, aliases, start date,
  episodes, score, member count, studios, genres, format, summary). Visitors read only the snapshot, so a Bangumi
  outage changes nothing on the site.
- **When it runs:** when a page is made, the daily cron refreshes linked pages, and unlinked pages are retried once a
  week. An admin can link, re-read or unlink in the page editor (`linkBangumi`). An unlinked page (`bangumi: null`)
  is never re-linked automatically, and one subject can only be on one page.
- **Precedence:** admin entries win. Bangumi fills blanks, and its portrait poster replaces a YouTube thumbnail
  cover (the thumbnail becomes the banner). Its names go into search through `namesOf`.

### What the new model changes

Checked 11 Dec: a search for "完美世界" returns 13 subjects, one per season (第二季, 第三季…), each with `date`,
`eps` and `platform`. `name_cn` is sometimes empty, so `name` (Chinese) stays the key.

- **The snapshot becomes columns.** `seasons.bangumi_id` holds the link. Start date, planned episodes and the
  poster move onto `seasons`/`shows`, and Bangumi's aliases go into `show_aliases` (kind `zh` or `other`). The
  snapshot's other fields (score, members, studios, genres) stay as a cached JSON column on `seasons`, because we
  only display them. `bangumi.ts` and its matching rules are reused as they are.
- **Per season, not per page.** Today one Yunhai page links to one subject. Under the new model each season links
  to its own subject (完美世界 第四季 → its own `bangumi_id`), which is how Bangumi lists them anyway.
- **Wider use, same limits.** Besides Yunhai-only shows, Bangumi is asked about two more things:
  - importer groups AniList can't match, before they become a page (replacing today's "Make Yunhai page" first step);
  - air dates, for seasons AniList has no schedule for (section 7).
- **Match to AniList:** a Bangumi season and an AniList entry are the same season if the native titles match
  after `normName` **and** the start dates are within 14 days. Then the season gets both ids.
- **Grouping:** a Bangumi season joins an existing show through the title root (`完美世界 第四季` → 完美世界),
  queued for review like AniList groups.
- **Etiquette (unchanged):** snapshots refreshed at most daily per subject, no bulk crawl, a few requests per run.
- **What Bangumi doesn't give:** English titles. They come from AniList when matched, else from the official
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
   them in a new admin screen, then write `shows`/`seasons`. Yunhai's own pages carry their Bangumi link over:
   `bangumi.id` → `seasons.bangumi_id`, aliases → `show_aliases`, a `bangumi: null` (admin unlinked) is kept as
   "don't auto-link". Generate `episodes` from `episode_sources` +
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
   Yunhai's own pages (with their Bangumi snapshots) out of `import_meta.local_shows`. This is the only step that can't be undone by a deploy, so a database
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

## Decisions (approved 11 Dec 2026)

1. URL prefix: **`/donghua/<slug>`**.
2. Soul Land 1 and Soul Land 2: **separate shows**.
3. AniList's split arcs (Soul Land's 31): **arcs inside one season**.
4. Order of work: **tables, backfill and admin review first**; Bangumi in the importer after that.

Step 1 is `supabase/migrations/0007_shows_seasons.sql`. It was tested on a local Postgres 16: it runs twice without
errors, the read rules work for visitors, trigram search works, and the rollback in its header leaves
`episode_sources` as before.

**Step 1 done, 11 Dec 2026:** 0007 was run on Supabase. Checked through the REST API:
- Visitors can read `shows`, `seasons`, `episodes` and `show_aliases`, get a 401 on the three server-only tables,
  and can't write.
- The server key reaches all seven tables.
- `episode_sources.episode_id` exists and is empty.

On Supabase (`en_US.UTF-8`), trigrams work on Chinese: `show_trgm('完美世界')` gives 5, and
`similarity('完美世界第四季','完美世界')` = 0.44. So the substring fallback in section 4 isn't needed.

**Step 2 review rules, decided 11 Dec 2026** (reviewed on /admin/model, applied as general rules in `src/lib/model/propose.ts`):
- A spin-off with a name of its own becomes its own show: 犬之茗 apart from 猫之茗, and 狂王 + 狂王2 apart from 西行纪.
  A differently named season stays in when the Chinese names share the show's name, or its English/pinyin title starts with the show's.
- 斗破苍穹三年之约 stays season 5: it has 13 episodes, a full season.
- Arcs that exactly fill a gap in the numbering become those seasons (妖神记 影妖篇 and 黑狱篇 are seasons 3 and 4).
  Otherwise the arcs stay and the gap is flagged (一念永恒, 凡人修仙传).
- "Part 2" in AniList's English title is the second half of the season before (非人哉 2).
  A guessed number must keep airing order, so 剑网3's 之长漂 is an arc.
- 风起洛阳 keeps `/donghua/luoyang`: "Luoyang" is its official English title.
- Prequels (前传), remakes (重制版), shorts (短片) and previews (前瞻) are specials. A final season (最终季) is a season.

**Step 2 done, 11 Dec 2026:** saved 376 shows, 729 seasons (637 seasons, 65 arcs, 16 specials, 11 films),
10,333 episodes, 4,100 names and 729 old-page redirects. The link statement (`LINK_SQL` in
`src/lib/model/save.ts`) pointed all 10,702 `episode_sources` rows at their episodes, and every row was checked
against its page and number. Episode numbers are unchanged: each old page id is one season. Nothing on the site
reads the new tables yet.
Undo: `delete from public.shows;` removes everything under the shows and empties `episode_sources.episode_id`.

**Step 5 changed, decided 11 Dec 2026:**
- **Signed-in data and notifications:** `supabase/migrations/0008_accounts_show_ids.sql` adds nullable `show_id` to
  `bookmarks`, `watch_history` and `push_follows`, and `episode_id` to `watch_history` (the last episode) and
  `push_sent` (unique, so an episode is announced once whatever page id it came under).
  - Database triggers fill them on every write, because signed-in writes can't read `show_redirects`. The app code is unchanged.
  - Existing rows are filled in the same migration. Pages not in the model get null until they are added; the fill part can be re-run.
  - Tested on a local Postgres 16: it runs twice without errors, fills rows when written as a viewer and as the server, viewers still can't read `show_redirects` or call the functions, deleting a show leaves the rows with null ids, and the rollback in its header removes everything.
- **Guest browser data moves to step 6:** `/api/id-map` and the localStorage `v2` keys ship in the same release that
  switches the URLs, because nothing reads show ids before then. Merging bookmarks of two seasons of one show also happens in step 6.

**Step 6 split, decided 11 Dec 2026:**
- **6a (pushed, 974a730):** one link helper (`src/lib/links.ts`, `src/lib/model/paths.ts`), off until 6b.
- **6b, the switch:** `MODEL_URLS = true` in `src/lib/model/paths.ts`.
  - Proxy sends `/anime/<id>` with a 308 to the show page (`/donghua/<slug>` for the season the show opens on, else
    `/donghua/<slug>/<season>`), and `/anime/<id>/watch/<ep>` to `/donghua/<slug>/<season>/<ep>`. Pages outside the
    model (no videos yet) keep `/anime/<id>`.
  - `/donghua` pages are indexed, with their own canonical URL and JSON-LD; the show page is titled with the show's
    name; the season it opens on points its canonical at the show page.
  - The sitemap lists the new addresses (show pages, the other seasons, every playable episode).
  - Links built in the browser (search box, header bell, history cards) still say `/anime/<id>` and get one redirect.
  - *Undo:* set `MODEL_URLS = false` and redeploy; everything goes back to `/anime` (browsers and Google may keep
    the 308s for a while).
- **6c, later:** search on `show_aliases`, after the top-5 comparison.
- **Guest data conversion dropped:** bookmarks, history, playback positions and follows stay keyed by page id, which
  is each season's id in the model, so the new pages read them as they are.

**Step 6c, search on whole shows (11 Dec 2026):** `src/lib/model/catalogue.ts` builds one search entry per show from
`show_aliases` plus its seasons' titles, shaped like a catalogue entry so the same matching applies. The search page
and the search box list each show once (linking to `/donghua/<slug>`), skip AniList results that are seasons of those
shows, and still list pages not in the model yet. Compared on 50 fixed queries before and after; reviewed before push.
