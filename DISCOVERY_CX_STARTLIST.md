# Cyclocross Startlist Source Discovery (CDM / CM)

> **Status note (2026-12-30):** The implementation uses **official ChronoRace PDFs only**; cyclinguptodate.com and idlprocycling.com news articles evaluated below are not used. Cyclocross24 was initially used to discover World Cup PDF links (ADR 11), but `cyclocross24.com` is blocked with HTTP 403 from GitHub Actions runner IPs. Active startlist flow (ADR 12): official World Cup race pages on `www.ucicyclocrossworldcup.com` link Men Elite `Participants` PDFs (`CDM`), and official Worlds startlists are fetched best-effort from ChronoRace blob candidate URLs derived from UCI competition pages (`CM`, `chronorace.blob.core.windows.net`). See `LADRs/12-cx-official-sources-after-github-egress-block.md`; the rest of this document is retained as historical discovery notes (its Cyclocross24 recommendation is superseded).

Date: 2026-12-28 · Spike branch: `spike/cx-startlist`
Scope: find a server-side-fetchable source for UCI Men's Elite Cyclocross World Cup (`CDM`) and World Championships (`CM`) startlists, usable from a plain Node 24 `fetch` in GitHub Actions with zero runtime dependencies.

## Recommendation (short version)

1. **Calendar / race identity:** `cyclocross24.com` (accessible, includes both `CDM` and `CM`, plain HTML).
2. **Startlist (primary):** `cyclinguptodate.com` startlist article, discovered through its sitemap, parsed from the HTML startlist table.
3. **Fallback (secondary):** `idlprocycling.com` startlist article, discovered through `sitemap/news.xml` (cleaner `First Last` names, but published only ~1 day before the race).
4. **Canonical but not recommended for parsing:** official World Cup `Participants` PDFs on `ucicyclocrossworldcup.com` (and ChronoRace PDFs for Worlds). They are the authoritative/source-of-truth entries and appear earlier, but are two-column Identity-H PDFs — extracting names with zero dependencies is not simple.

`startlist_status: "unavailable"` should mean: the race is known from the calendar, all index/calendar requests succeeded, but no matching Men's Elite startlist has been published yet (or the published article has no Men's Elite table yet). Network errors / non-2xx / malformed HTML structure should fail loudly, as with the existing road pipeline.

## Source evaluation

| Source | Access from server (`curl` / Node fetch) | CDM + CM | Content / format | Timing | Verdict |
|---|---|---|---|---|---|
| **cyclinguptodate.com** | 200, no challenge | Both verified (8 World Cup rounds 2026/27 + Worlds Hulst 2026) | Full Men's Elite HTML table: `BIB \| Rider \| Team`; rider names `LAST First` for World Cups, `First Last` in the Worlds article | Published ~3 days to same-day morning before race (samples below) | **Primary** |
| **idlprocycling.com** | 200, no challenge | `CDM` rounds verified; Worlds not verified in recent sitemap | Full Men's Elite list as one `<div class="paragraph-content">` per rider: `N First Last (Country)` | Day before race (samples below) | **Fallback** |
| **ucicyclocrossworldcup.com** (official World Cup) | 200 for HTML and PDF | `CDM` only (Worlds has separate site) | Race page has a `Participants` PDF link per category when published. PDF = ChronoRace entries, 2-column, CID/Identity-H subset fonts, Form XObjects | PDF report created ~5 days before race; not present for next race yet | Availability/canonical reference; PDF parsing is a blocker |
| **cyclocross24.com** | 200, no challenge | Both (`data-race-class='CDM'` and `'CM'`) | Full-season calendar HTML, race pages, links to official PDFs. Does **not** host rider names before the race | Race page links PDF as soon as official publish it | **Calendar + availability signal** |
| **procyclingstats.com** | **403 Cloudflare challenge** (`cf-mitigated: challenge`) for curl and Node fetch, including PDF endpoint | Yes in principle | Browser renders HTML table (`Individual participants`, `LAST First`), but server fetch gets “Just a moment…” | n/a | **Not CI-viable** |
| **cyclingflash.com / wielerflits.be / wielerflits.nl / firstcycling.com / cxmagazine.com** | **403 Cloudflare / bot challenge** | Yes in principle | Search snippets show clean `First Last` tables (cyclingflash/wielerflits) | n/a | **Not CI-viable server-side** (cyclingflash has a paid authenticated API; not usable here) |
| **sportpress.international** | 200 | Some `CDM` pages | Only “Prominent Riders” (~18) + Luxembourgish riders, **not full startlist**; published at/after race | Too late / incomplete | Reject |
| **domestiquecycling.com** | 200 | **No CX race pages** | `race_calendar` contains only road categories (`1/2.UWT`, `1/2.Pro`, `1/2.1`, `1/2.2`), no cyclocross entries; `sitemap_cyclingRace.xml` has no CX races; guessed CX edition URLs return 404. Site has CX *news* only | n/a | Reject |

### PCS detail

- Race list URL given in task (`/races.php?s=cyclo-cross&...`) and race startlists both return HTTP 403 Cloudflare challenge from this environment via curl and Node `fetch`. In the user's real browser the page works (proves bot protection, not a dead URL), showing an HTML table and a PDF link like `https://www.procyclingstats.com/pdf/startlist.php?id=117658`.
- Rider format is `LAST First` (`VAN DER POEL Mathieu`), teams separate, with DNS/dropout controls. Not usable in a GitHub Action without browser automation or the paid PCS API.

### Domestique detail

- `/en/cycling-races/` embeds `race_calendar`; category counts observed: `1.WWT`, `2.WWT`, `1.UWT`, `2.UWT`, `1.Pro`, `2.Pro`, `1.1`, `2.1`, `1.2`, `2.2`. Zero cyclocross entries.
- Domestique publishes cyclocross news/overviews (e.g. “26/27 Cyclocross season overview”), but no structured race/startlist pages for CX. No integration path here.

## Concrete source URLs and extraction

### 1. Calendar (`cyclocross24.com`)

- `GET https://cyclocross24.com/calendar/` (≈440 KB HTML, 200 via plain Node fetch).
- Rows are `<li class='cx-cal-row ...' data-race-class='CDM' data-race-country='FR'>` (also `CM` for Worlds).
- Each row contains:
  - `<time datetime='2026-12-29'>`
  - race hub link `href='/race/besancon/'` and title `UCI World Cup Besançon`
  - class text `CDM` / `CM`
  - optionally, when a startlist exists, `data-race='18705'` and `href='/race/18705/'` with `aria-label='Start List ... - Men Elite'` and class `.cx-cal-startlist`.
- Race page `https://cyclocross24.com/race/18705/` contains the Men's Elite `Start List` section linking to the official PDF, e.g.:
  `https://www.ucicyclocrossworldcup.com/storage/programs/file_participants/597/597.pdf?t=1798100162`.
- Worlds row on 2027-01-31: `/race/world-championships/` (`CM`, `data-race='18829'`; no startlist link yet at spike time).
- Note: cyclocross24 locative slugs are convenient for discovery (`besancon`, `gavere`), and the calendar is the cleanest single source covering both CDM and CM.

### 2. Primary startlist (`cyclinguptodate.com`)

There is **no deterministic URL pattern** for the article path; slugs vary (`/cycling/...` vs `/cyclocross/...`, `startlist` vs `startist` typo, word order varies). Discovery is required.

**Discovery**

- Fetch `GET https://cyclinguptodate.com/sitemap/news-latest.xml` (200, ~1.1 MB, 4000 URLs, covers back to 2026-07-01 at spike time, each `<url>` has `<loc>` + `<lastmod>`).
- Filter URLs where:
  - URL contains `cyclocross-world-cup` (or `cyclocross-world-championships` for `CM`), and
  - `<loc>` contains the normalized locality from the calendar title (strip accents, lowercase, `ç`→`c`, `á`→`a`, drop punctuation; e.g. Besançon → `besancon`), and
  - URL matches `starti?st` / `startlist`, and
  - article `lastmod` / `datePublished` is within a small window around the race date (e.g. race date −7d … race date). This disambiguates the same race in different seasons.
- Example matched URLs for 2026/27:
  - `https://cyclinguptodate.com/cyclocross/startlist-and-where-to-watch-in-usa-and-uk-besancon-cyclocross-world-cup-2026-favourites`
  - `https://cyclinguptodate.com/cycling/startlist-and-where-to-watch-in-usa-and-uk-gavere-cyclocross-world-cup-2026-favourites`
  - `https://cyclinguptodate.com/cyclocross/glasgow-cyclocross-world-cup-2026-startlists-favourites-and-where-to-watch-live-in-the-usa-and-uk`, `.../tabor-cyclocross-world-cup-2026-startlists-...`, `.../koksijde-cyclocross-world-cup-2026-startlist-...`, etc.
  - Worlds 2026: `https://cyclinguptodate.com/cycling/2026-cyclocross-world-championships-startlist-map-favorites-how-to-watch-live-and-on-tv-mathieu-van-der-poel-in-the-usa-and-uk`
- Alternative smaller lookup: race tag page `https://cyclinguptodate.com/world-cup-<city-slug>` (verified for `world-cup-besancon`, contains the startlist article link); keep sitemap as generic fallback because tag slugs may change for new races.

**Extraction** (from the fetched article HTML, ~450–600 KB)

- Find the heading matching `/Startlist men'?s elite/i` (samples: “Startlist men's elite Gavere World Cup 2026”, “Startlist men's elite Besançon World Cup 2026”).
- Take the first `<table>` after that heading and before the women's heading.
- Header row: `BIB | Rider | Team`. For each subsequent `<tr>`, take the second `<td>` text, strip tags, decode HTML entities, trim.
- Rider cell values are usually `LAST First` (`VAN DER POEL Mathieu`, `VAN AERT Wout`); some articles (Worlds 2026) are `First Last` (`Mathieu van der Poel`). Do not assume order; normalize for matching (below).
- Besançon Men's Elite had 43 rows vs 48 entries in the official PDF; the missing entries are substitutes marked `S-` in the official PDF. For normal starters the table is complete.

**Sample (Gavere Men's Elite, cyclinguptodate, race 2026-12-26, article lastmod 2026-12-24T17:21+01:00)**

```json
[
  { "bib": "1",  "rider": "VAN DER POEL Mathieu", "team": "Alpecin - Premier Tech" },
  { "bib": "2",  "rider": "DEL GROSSO Tibor",    "team": "Alpecin - Premier Tech" },
  { "bib": "20", "rider": "VAN AERT Wout",        "team": "Team Visma | Lease a Bike" }
]
```

After normalization, both watched riders match: `VAN DER POEL Mathieu` → `Mathieu van der Poel`; `VAN AERT Wout` → `Wout van Aert`.

### 3. Fallback startlist (`idlprocycling.com`)

**Discovery**

- `GET https://www.idlprocycling.com/sitemap/news.xml` (200, ~557 KB, 358 recent items; RSS-like `<item><title>…</title><link>…</link>`).
- Match `<title>` containing `<year> <Locality>` + `World Cup` + `start list` (e.g. “2026 Namur World Cup start list | …”, “2026 Gavere World Cup cyclocross start list | …”) — slugs themselves are not predictable.
- Verified articles exist for Ostrava (2026/27), Antwerp, Koksijde, Gavere, Namur, Besançon, Glasgow. World Championships article was not verified in the recent feed.

**Extraction**

- Find the heading “<year> <Locality> Cyclocross World Cup - Elite Men start list” (or “Elite Men start list”).
- Take following `<div class="... paragraph-content ...">` blocks until the next heading/section; keep lines matching `/^\d+\s+(.+?)\s+\([^)]+\)$/`; strip leading bib number and trailing `(Country)`.
- Names are `First Last` (`Wout van Aert`, `Tibor Del Grosso`), which matches `riders.txt` casing for `Wout van Aert` but note `Del` vs `del` variation for others. Always run the same normalized comparator.
- Besançon article datePublished `2026-12-28T16:17Z` for race 2026-12-29; Namur `2026-12-26T08:17Z` for race 2026-12-27. Tight timing (may publish after an 18:00 UTC cron on the preceding day).

### 4. Official PDFs (canonical reference; not primary parser)

- World Cup page: `https://www.ucicyclocrossworldcup.com/en/calendar/2026-2027/<city-slug>` (links from `/en/calendar`; slug suffix is unstable, e.g. `besancon-2`, `gavere-4`).
- Page includes per-category `Participants` links, e.g. Men Elite:
  `https://www.ucicyclocrossworldcup.com/storage/programs/file_participants/597/597.pdf?t=1798100162`
  (IDs are arbitrary and not derivable; must read the race page HTML.)
- Besançon Men Elite PDF: report created `THU 24 DEC 2026 09:02` for race `TUE 29 DEC 2026` → ~5 days ahead. Next race Zonhoven (2027-01-03) had no `Participants` link yet on 2026-12-28.
- PDFs are generated by ChronoRace, 1–2 pages, two-column layout, text in FlateDecode Form XObjects, CID/Identity-H subset fonts with ToUnicode CMaps. `pdftotext` works locally, but plain Node stdlib would require a custom PDF/cmap/position parser — disproportionately complex versus the HTML sources.
- Worlds 2026 startlist was a ChronoRace blob PDF (`https://chronorace.blob.core.windows.net/webresources/20260130_cro/hul_cro_entries.pdf`) linked from cyclingfans/cyclocross24; don't build on these URLs.

## Rider name matching vs `riders.txt`

Current watchlist (`riders.txt`): `Tadej Pogacar`, `Mathieu van der Poel`, `Jonas Vingegaard`, `Remco Evenepoel`, `Wout van Aert`, `Paul Seixas`.

Problems with exact string matching against CX sources:

1. **Name order:** World Cup tables/PDF/PCS use `LAST First` (`VAN DER POEL Mathieu`, `VAN AERT Wout`, `POGAČAR Tadej`); IDL and Worlds table use `First Last`.
2. **Casing:** uppercase surnames vs `van der Poel` / `van Aert` lowercase particles. `Mathieu van der Poel` ≠ `VAN DER POEL Mathieu` as exact strings.
3. **Diacritics:** `riders.txt` has `Tadej Pogacar` without `č`; official sources use `POGAČAR Tadej`. Other riders in tables have `Bäckstedt`, `Boroš`, `Chladoňová`, `Rémi` etc.
4. **Bib / country / team suffix:** `2 Tibor Del Grosso (Netherlands)` (IDL) vs separate BIB/Team columns (cyclinguptodate) vs team on next line (PDF).
5. **Team names differ** everywhere; never match on team.
6. **Substitutes / DNS:** official PDF marks `S-` substitutes and `NCh`/`WCh` tags; cyclinguptodate tables list starters only. Decide whether substitutes should count as present.

**Recommended normalization** (pure function, shared by watchlist and parsed names):

```
normalize(name):
  strip HTML/entities, strip leading bib number if present, strip trailing "(Country)" if present
  Unicode NFD, remove combining marks (diacritic-insensitive)
  lowercase
  replace hyphens, apostrophes and punctuation with spaces
  collapse whitespace; split into tokens; sort tokens; join with single space
```

Compare normalized watchlist entries to normalized startlist names (set membership). This handles order (`VAN DER POEL Mathieu` → `der mathieu poel van` = `Mathieu van der Poel`), casing, accents (`POGAČAR Tadej` → `pogacar tadej` = `Tadej Pogacar`) and multi-word surnames/given names. Token sorting can theoretically collide two different names with identical token sets (negligible for this domain); if desired, detect `LAST First` order by checking whether surname token is uppercase in raw input, but token-signature matching is simpler and robust for the current list. Keep original watchlist spelling in `matched_riders`.

## Timing observations

| Race (2026/27) | Race date | Cyclinguptodate published | IDL published | Official PDF created |
|---|---|---|---|---|
| Gavere (CDM) | 2026-12-26 | 2026-12-24 17:21 CET | (day before) | — |
| Namur (CDM) | 2026-12-27 | 2026-12-24 17:30 CET | 2026-12-26 08:17Z | — |
| Besançon (CDM) | 2026-12-29 | 2026-12-28 10:05Z | 2026-12-28 16:17Z | 2026-12-24 09:02 CET (~5d) |
| Glasgow (CDM) | 2026-12-13 | 2026-12-13 12:54 CET (race day) | — | — |
| Zonhoven (CDM) | 2027-01-03 | not yet at 2026-12-28 | not yet | not yet |

So startlists typically appear **1–3 days before**, occasionally **race-day morning**; official PDFs appear earlier (~5 days) but need a PDF parser. Before publication, the tool should still report the race with `startlist_status: "unavailable"` (per ADR 8). Because the daily Action runs at 18:00 UTC, a race-day-morning article will not be seen on the preceding day's run; that is acceptable if `unavailable` is the intended state, but worth deciding.

## Proposed integration shape (no code written)

- Add a CX calendar parser (e.g. `src/cyclocross.ts`):
  - `parseCxCalendar(html): CxRace[]` filtering `data-race-class` in `["CDM", "CM"]`, Men Elite category; fields: date, title, country, race key/slug, class, optional cyclocross24 startlist URL.
  - Keep existing `selectNextDate` / `buildOutput` / status logic; race output needs a `url` field (cycle through a stable race page URL, not necessarily the news article).
- Add startlist module `src/cx-startlist.ts`:
  - `normalizeRiderName(raw): string`
  - `findStartlistArticle(sitemapXml, race): string | null` (cyclinguptodate; also `findIdlArticle(newsXml, race)` fallback)
  - `parseCyclingUpToDateStartlist(html): string[]` (find men's elite heading → HTML table → Rider column)
  - `parseIdlStartlist(html): string[]` (find Elite Men section → paragraph rows → strip bib/country)
  - `parseStartlist`-style contract: return `string[]`; empty array means “not published” (`unavailable`).
- Error semantics:
  - Calendar fetch/sitemap fetch failure, non-2xx, network timeout → throw (fail loudly, same as `src/fetch.ts`).
  - Sitemap fetched successfully, no matching article → `unavailable` (no error).
  - Matching article fetched 200 but no Men's Elite heading/table yet → `unavailable`.
  - Article fetched 200, heading exists but table/rows are structurally broken → throw parse error (or treat empty as unavailable; recommend explicit parse error to avoid silently hiding a layout change).
  - Odd HTTP 403/429 from a source → throw loudly; no stealth/bypass in CI.
- URL scheme summary:
  - Calendar: fixed `https://cyclocross24.com/calendar/`.
  - Cyclocross24 race page: `https://cyclocross24.com/race/<slug>/`; Men Elite page `https://cyclocross24.com/race/<numericId>/` (id not derivable from slug; read from calendar).
  - Official WC race page: `https://www.ucicyclocrossworldcup.com/en/calendar/2026-2027/<official-slug>` (slug parsed from `/en/calendar`); PDF link ids parsed from that page.
  - Cyclinguptodate/IDL article URL: **not derivable**; must discover via sitemap matching by race locality + date window.
- Existing GitHub Action blocker check: `cyclocross24.com`, `cyclinguptodate.com`, `idlprocycling.com`, `ucicyclocrossworldcup.com` all answered 200 to Node 24 default `fetch` with no cookies, no JS, no browser. `procyclingstats.com`, `cyclingflash.com`, `wielerflits.*`, `firstcycling.com`, `cxmagazine.com` all returned Cloudflare 403 challenge from this environment (assume at least as strict from GitHub-hosted runner IPs).

## Open questions for decision

1. Is relying on a third-party news site (`cyclinguptodate.com`, fallback `idlprocycling.com`) acceptable, or do you prefer the official ChronoRace PDFs and accept a minimal zero-dependency PDF text extractor (much more code/risk)?
2. For the `url` published in `output.json`, what should CX races link to: cyclocross24 race page, official World Cup race page, or the startlist source article/PDF?
3. Should substitute entries (`S-` in official PDF) count as “in the startlist”? Current HTML tables only include starters.
4. Should the diacritic-insensitive, order-insensitive name normalizer also be used for road/Domestique matching (one shared matcher), or only for CX? Using it globally is safer but slightly changes existing matching semantics.
5. Timing policy: is it acceptable that some races flip from `unavailable` to `matched` only on the day-before or race-day-morning run (e.g. Glasgow article appeared race-day morning)? Do you want an extra fallback to official PDFs for earlier availability?
6. How should calendar source be chosen: cyclocross24 (covers CDM + CM in one HTML page, no bot challenge) vs parsing official World Cup calendar + separate Worlds site? Cyclocross24 is much simpler for a spike, but it is still a third-party site.
7. Sitemap fetch is ~1.1 MB on every run; acceptable, or should we prefer the smaller per-race tag page (`/world-cup-<city>`) plus sitemap fallback?
