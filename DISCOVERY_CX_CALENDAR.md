# Discovery: UCI Cyclocross Calendar Source (CDM + CM)

> **Status note (2026-12-30):** Cyclocross24 was initially implemented (ADR 11) but is **not** usable from GitHub Actions — `GET https://cyclocross24.com/calendar/` (and race pages) return HTTP 403 Cloudflare challenges from GitHub runner IPs. The active CX sources are now official: UCI World Cup calendar/race pages on `www.ucicyclocrossworldcup.com` (`CDM`) and UCI discipline/hub/detail pages on `www.uci.org` (`CM`), with official ChronoRace PDFs for startlists. See `LADRs/12-cx-official-sources-after-github-egress-block.md`. The rest of this document is retained as historical discovery notes (its Cyclocross24 recommendation is superseded).

Date: 2026-12-28 · Branch: `spike/cx-calendar` · Scope: read-only source discovery (no production code changes)

## Recommendation

**Use Cyclocross24's server-rendered calendar as the primary source**, with UCI competition pages as a fallback/authoritative cross-check.

```
GET https://cyclocross24.com/calendar/
```

- One unauthenticated HTML request covers the current season (`2026-2027`), all disciplines/categories, including **CDM (World Cup)** and **CM (World Championships)**.
- Plain Node 24 `fetch()` and `curl` both return `200` from this environment; no cookies, JS, API key, or login.
- Fronted by Cloudflare/PHP but no challenge/interstitial on `/calendar/` or race pages. `robots.txt` has `User-agent: * Allow: /` (only named AI-training crawlers are disallowed; consult terms before redistributing content).
- Contains the exact fields needed for selection: race date, title, country, class (`CDM`/`CM`), race URL, and a Men Elite race ID. Also includes past/future rows for the season, so filter by date.

Main caveat: **pre-race start lists are not in the calendar HTML**. World Cup race pages link a PDF on `ucicyclocrossworldcup.com` only once published (Besançon's Men Elite start list PDF appeared ~24 Dec for a 29 Dec race). World Championships start list availability is currently absent. This is a separate integration risk; see "Open questions".

## Source evaluations

### 1. Domestique (current source) — does NOT cover CX

- Live `GET https://www.domestiquecycling.com/en/cycling-races/` returns `200` with `var race_calendar` (466 entries on 2026-12-28) but only road categories: `1.UWT`, `2.UWT`, `1.WWT`, `2.WWT`, `1.Pro`, `2.Pro`, `1.1`, `2.1`, `1.2`, `2.2`.
- No `CDM`, `CM`, `CX`, or cyclocross entries in `race_calendar`; `?discipline=cyclo-cross` returns the identical page; `/en/cyclo-cross/` and `/en/cx/` are `404`.
- Domestique does publish an editorial overview article: `/en/news/26-27-cyclocross-season-overview-schedule-and-results/`. It has an unordered HTML list of World Cup dates/venues and World Championships (`29-31 January`, Oostend), but no race-class field, race URLs/IDs, or start lists. Not a viable calendar feed.
- `matchcenter` was absent from today's live page, as already noted in the spike brief.

**Verdict:** rejected for CX; keep Domestique for road only.

### 2. ProCyclingStats (PCS) — blocked by Cloudflare

- `GET https://www.procyclingstats.com/races.php?s=cyclo-cross&season=2027&category=1&classification=CDM&filter=Filter` returns `403` with `cf-mitigated: challenge` (`Just a moment...`), both with browser-like headers and plain curl; `webfetch` returned a non-2xx error (`402`).
- Same `403` Cloudflare challenge for `classification=CM` and `/races/cx`.
- PCS season semantics: `season=2027` means the **2026/27 CX season** (season labelled by its ending calendar year), matching the example URL.
- PCS distinguishes `classification=CDM` (World Cup) from `CM` (World Championships) in query filters/HTML, but this cannot be reliably automated from a GitHub Action without solving/defeating bot protection, which is out of scope.

**Verdict:** rejected as a production source.

### 3. Cyclocross24 — recommended primary

URL: `https://cyclocross24.com/calendar/`  
(also `https://cyclocross24.com/calendar/2026-2027/ME/`; the unfiltered page has the same relevant rows. The page currently defaults to `2026-2027`, and `data-season='2026-2027'` appears on `.cx-cal-container`. A future season path such as `/calendar/2027-2028/` is `404` until the site creates it.)

#### Parse shape

No embedded JS app state needed; rows are plain HTML `<li>` items:

```html
<li class='cx-cal-row ' data-race-class='CDM' data-race-country='FR'>
  <time datetime='2026-12-29'>...</time>
  ... <img class='flag bs16' alt='France' ...>
  <a href='/race/besancon/'><div class='cx-cal-truncate'>UCI World Cup Besançon</div></a>
  <div class='cx-cal-class ...'>CDM</div>
  ... <div class='cx-cal-winner ...' data-race='18705'>...
</li>
```

Extract per row:
- `data-race-class` → `CDM` or `CM` (this is a real `<ul><li>` list; also has filter checkboxes `cx-class` including `CDM`, `CM`, `CC`, `CN`, `C1`, `C2`)
- `<time datetime='YYYY-MM-DD'>` → race date
- `.cx-cal-truncate` → title
- `.cx-cal-race a[href]` → `/race/<slug>/` (absolute URL `https://cyclocross24.com/race/<slug>/`)
- `img.flag[alt]` → country name (and `data-race-country` → ISO-2)
- `.cx-cal-winner[data-race]` → Men Elite race ID (e.g. `18705`), used for individual `https://cyclocross24.com/race/<id>/` page

There is also a JSON-LD block `<script id='cx-jsonld'>` containing a `@graph` of `SportsEvent` objects with `name`, `startDate`, `endDate`, `location`, `url`, and `eventStatus` (including `EventCancelled`). It is useful for validation, but **does not carry classification (`CDM`/`CM`) or the Men Elite race ID**, so row parsing is required. Note that at event level World Championships spans `2027-01-29` to `2027-01-31` (`2027-01-30` to `2027-01-31` in the calendar JSON-LD listing), while the calendar's CM row is correctly dated **`2027-01-31`**, the Men Elite race day (confirmed by UCI schedule below).

#### Actual upcoming CDM/CM rows from today's fetch (2026-12-28)

```json
[
  {
    "date": "2026-12-29",
    "class": "CDM",
    "title": "UCI World Cup Besançon",
    "country": "France",
    "url": "https://cyclocross24.com/race/besancon/",
    "raceId": "18705"
  },
  {
    "date": "2027-01-03",
    "class": "CDM",
    "title": "UCI World Cup Zonhoven",
    "country": "Belgium",
    "url": "https://cyclocross24.com/race/zonhoven/",
    "raceId": "18731"
  },
  {
    "date": "2027-01-17",
    "class": "CDM",
    "title": "UCI World Cup Benidorm",
    "country": "Spain",
    "url": "https://cyclocross24.com/race/benidorm/",
    "raceId": "18808"
  },
  {
    "date": "2027-01-23",
    "class": "CDM",
    "title": "UCI World Cup Hamme",
    "country": "Belgium",
    "url": "https://cyclocross24.com/race/hamme/",
    "raceId": "18813"
  },
  {
    "date": "2027-01-24",
    "class": "CDM",
    "title": "UCI World Cup Hoogerheide",
    "country": "Netherlands",
    "url": "https://cyclocross24.com/race/hoogerheide/",
    "raceId": "18819"
  },
  {
    "date": "2027-01-31",
    "class": "CM",
    "title": "UCI World Championships Oostende",
    "country": "Belgium",
    "url": "https://cyclocross24.com/race/world-championships/",
    "raceId": "18829"
  }
]
```

Trimmed fixture row (Besançon, Men Elite):

```html
<li class='cx-cal-row ' data-race-class='CDM' data-race-country='FR'>
  <time datetime='2026-12-29'>Tue 29 Dec</time>
  <img class='flag bs16' alt='France' ... />
  <a href='/race/besancon/'><div class='cx-cal-truncate'>UCI World Cup Besançon</div></a>
  <div class='cx-cal-class ...'>CDM</div>
  <div class='cx-cal-winner ...' data-race='18705'>
    <a href='/race/18705/' aria-label='Start List UCI World Cup Besançon 2026 - Men Elite'>
      <div class='cx-cal-startlist'>Start List</div>
    </a>
  </div>
</li>
```

Trimmed fixture row (World Championships, Men Elite race day):

```html
<li class='cx-cal-row ' data-race-class='CM' data-race-country='BE'>
  <time datetime='2027-01-31'>Sun 31 Jan</time>
  <img class='flag bs16' alt='Belgium' ... />
  <a href='/race/world-championships/'><div class='cx-cal-truncate'>UCI World Championships Oostende</div></a>
  <div class='cx-cal-class ...'>CM</div>
  <div class='cx-cal-winner ...' data-race='18829'></div>
</li>
```

A zero-dependency Node prototype using `fetch()` + regex over `li.cx-cal-row` produced the JSON above with 6 results.

#### Startlist / verification observations

- Race page `https://cyclocross24.com/race/besancon/` (and `/race/18705/` for Men Elite) has schedule times (Men Elite 15:10 local for Besançon), links to TV/live timing, and a "Start List" link to:
  `https://www.ucicyclocrossworldcup.com/storage/programs/file_participants/597/597.pdf?t=1798100162` (PDF, `200 application/pdf`, 1 page). The PDF is text-extractable (`pdftotext` shows rider names as `DEL GROSSO Tibor`, `NYS Thibau`, etc., i.e. **Last First**, with team/nation columns; we do not need to parse it in this spike).
- Future races (Zonhoven `/race/18731/`, World Championships `/race/18829/`) currently show `Start List: -` / no PDF. World Championships currently has no linked startlist.
- No HTML startlist URL patterns worked (`/race/<slug>/startlist/`, `/race/<id>/startlist/`, `/start-list/`, etc. all `404`). Once a race is finished the race page links to results pages with rider links, but that is too late for a pre-race selection.

### 4. UCI official — authoritative fallback / cross-check

All checked UCI pages return `200` to plain HTTP and are server-rendered, but require parsing HTML-escaped JSON inside `data-props` and following hub/detail links. There is no single simple calendar endpoint observed.

World Cup competition hub:
- `https://www.uci.org/competition-hub/2026-2027-uci-cyclo-cross-world-cup/3APtSBMZiex8HEiKpNr8rg?tab=races-results`
- Embedded `CalendarSchedule` data lists all 12 rounds with dates, venue, country, and a `/competition-details/2027/CRO/<id>` link (e.g. Besançon `2026-12-29` → `/competition-details/2027/CRO/79211`; Hoogerheide `2027-01-24` → `/competition-details/2027/CRO/79191`).

World Championships hub:
- `https://www.uci.org/competition-hub/2027-uci-cyclo-cross-world-championships/5VLL2BRMbgM6HA3KRXUSyL?tab=races-results`
- Embedded schedule: `29 Jan - 31 Jan 2027`, `CM - UCI World Championships`, Wellington Racecourse, Belgium; details link `/competition-details/2027/CRO/74371`.

Competition detail page (strong structured data):
- `https://www.uci.org/competition-details/2027/CRO/74371` (World Championships) contains:
  - `competitionClass: "CM - UCI World Championships"`
  - `schedule.items`: `31 Jan 2027` → includes `Men Elite` (`raceClass: "CM - UCI World Championships"`), while 29 Jan is team relay and 30 Jan has other categories.
- `https://www.uci.org/competition-details/2027/CRO/79165` (Ostrava World Cup #1) contains `competitionClass: "CDM - UCI World Cup"` and `schedule.items[0].races` including `Men Elite` on `27 Nov 2026`.
- Evidence `competition-details` links are available in the hub page; also the discipline page `https://www.uci.org/discipline/cyclo-cross/27qDl3RfvZBNwx1GhqJTwj?tab=races-results` contains hub links for the current World Cup and World Championships.

**Verdict:** good fallback/authoritative verification for classification and the Men Elite race date, but more requests/parsing than Cyclocross24.

### 5. Wikipedia — emergency fallback only

- MediaWiki API works without auth: `https://en.wikipedia.org/w/api.php?action=parse&page=2026%E2%80%9327_UCI_Cyclo-cross_World_Cup&prop=text&format=json&formatversion=2` (`200`); race table includes Besançon (`2026-12-29`, row 8) and Hoogerheide (`2027-01-24`, row 12).
- `2027_UCI_Cyclo-cross_World_Championships` page gives date range `29–31 January 2027` and Ostend, but not Men Elite race day explicitly in the lead/wikitext; classification is implicit in page title rather than a structured field; articles lag announcements and have no startlists.
- A calendar parser over wiki HTML would need fragile table parsing and special-casing the separate championships page.

### 6. Other probes

| Source | Result |
| --- | --- |
| `https://www.ucicyclocrossworldcup.com/en/calendar` | `200`, plain HTML cards with date (`dd/mm/yy`), venue, race links (`/en/calendar/2026-2027/<slug>`). Covers **World Cup only** (no World Championships), no classification field, but useful fallback for CDM dates. |
| `https://www.ostend2027.com/en` | `200`, Worlds event site; not a machine-readable calendar feed. |
| `https://www.flandersclassics.be/en/calendar` | `404`. |
| `https://firstcycling.com/race.php?r=604&y=2027` | `403` Cloudflare challenge. |
| `https://www.cx-statistics.be/` | DNS does not resolve. |
| `https://cxstats.com/` | Connection reset peer. |

## Integration notes / schema fit

Recommended architecture: a separate source module (e.g. `src/cyclocross.ts`) exporting `parseCxCalendarPage(html): Race[]` and a fetch wrapper, feeding the same selection/build pipeline (or a merged `Race[]` from both sources). Keep `domestique.ts` unchanged for road.

Mapping to existing `Race` / `OutputRace`:

| Existing field | CX source mapping |
| --- | --- |
| `date` | `<time datetime>` from calendar row (Men Elite race day; WCH = `2027-01-31`) |
| `title` | `.cx-cal-truncate` (e.g. `UCI World Cup Besançon`, `UCI World Championships Oostende`) |
| `edition_url` | race page URL `https://cyclocross24.com/race/<slug>/`; note `buildOutputRace` currently appends `startlist/`, which is wrong for CX |
| `country` | `img.flag[alt]` (and ISO-2 in `data-race-country`) |
| `time_start`, `time_end`, `distance`, `location_start`, `location_end` | `null` from calendar; race page has schedule time (e.g. Men Elite 15:10) if later desired, but no timezone metadata in the row |
| `stage_type`, `stage_number`, `total_stages` | `"one-day"` (or `null`) / `null` / `null`; CX events are single races, WCH is a multi-category single-day race for Men Elite |
| `state` | derive `"upcoming"` when `date >= today`, otherwise `"finished"`; filter out cancelled rows (`EventCancelled` / `linethrough` / "Cancelled" where present) |

Extra fields worth adding (optional, backward-compatible):
- `classification: "CDM" | "CM"` (from `data-race-class`) — needed to distinguish World Cup vs World Championships and for filtering, even though `Race` currently has no classification field.
- `discipline: "cyclocross"` (or a source discriminator) — useful in merged output so consumers know why a race is non-road.
- `source_race_id` (the `data-race` Men Elite ID) — useful for fetching the individual race page/startlist.
- `end_date` only if the UI must show the multi-day World Championships span (`2027-01-29`–`2027-01-31`); not needed for selection if using the Men Elite race day.

Output: `OutputRace` currently has no `classification`/`discipline`; adding them is additive but requires updating `openapi.yaml`/examples if kept. Also update `buildOutputRace` so CX URLs are not blindly suffixed with `startlist/` (e.g. let CX `Race` carry a final `url` or use a source-aware URL builder).

## Open questions for you to decide

1. **Unified pipeline vs separate CX pipeline:** Should CX races be merged with road races into one chronological "next race" selection, or published as a separate CX track/field in `output.json`? Existing selection takes the earliest date globally, then checks only races on that date; adding CX changes which date wins.
2. **Watchlist semantics:** Current road flow selects the next race date first and reports `no_match`/`unavailable` rather than skipping ahead to the next race that actually contains a watched rider. Adding CX raises the same question: should a CX race be included only when a watched rider is confirmed in its startlist, and should unconfirmed/unavailable startlists be skipped? If so, this is a behavior change/extension from current road logic.
3. **Startlist source for CX:** Pre-race CDM startlists are PDFs (currently from `ucicyclocrossworldcup.com`); World Championships startlist source/URL is not yet published. Options are a PDF parser (zero-dependency constraint makes this nontrivial/brittle), a different structured source (not found in this spike), or accepting `unavailable` until race day/results. Also PDF names are `LAST First` and may differ from `riders.txt` `firstName lastName` (accents/formatting), so normalization would be needed.
4. **Date semantics:** Existing `selectNextDate` uses strict `date > today` and the cron runs 18:00 UTC. CX Men Elite races start mid-afternoon CET (e.g. 15:10 CET = 14:10 UTC), so on race day after 18:00 UTC the race would already be excluded. Confirm whether that is acceptable (consistent with existing road behavior) or whether "today/ongoing" should be included for one-day CX races.
5. **Season rollover / source lifecycle:** Cyclocross24 `/calendar/` currently defaults to `2026-2027` and has no `2027-2028` page yet; after the 2027 Worlds there are zero upcoming CDM/CM rows until the next season is published. Decide how to handle off-season (empty output vs hide CX vs query season parameter) and validate the source's season/robots/terms posture before production use.
6. **Cancellation/classification edge cases:** Some rows can be cancelled (e.g. an upcoming C2 "Pétange" row is marked cancelled via `linethrough`/JSON-LD `EventCancelled`). Ensure cancellation filtering and only `CDM`/`CM` classes are included; World Championships `CM` row uses Men Elite race day while event metadata spans three days.
