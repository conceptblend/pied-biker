# Bike Buddy — Functional Requirements

## What it does

A daily GitHub Action that finds the next UCI Men's Elite road race (UWT) or
cyclocross World Cup / World Championships race (`CDM`/`CM`) featuring any
rider on a personal watchlist, then publishes the result as a JSON file on
GitHub Pages.

---

## Inputs

### Rider watchlist
- Plain text file committed to the repo (`riders.txt`), one rider name per line.
- Names are written in `firstName lastName` form, but matching is normalized for
  all races: order (`LAST First` vs `First Last`), case, diacritics, punctuation,
  leading bib numbers and trailing `(Country)` are ignored. `matched_riders`
  preserves the watchlist's original order and spelling.

---

## Data sources

### Road: Domestique

Both variables are embedded in the same page and extracted with a single HTTP request:

```
GET https://www.domestiquecycling.com/en/cycling-races/
```

#### 1. Race calendar — `var race_calendar`
Full-season catalog of all races. Used for filtering and selecting the next race.
- Keyed by numeric ID; each entry has `state`, `category`, `dateStart`, `dateEnd`, `url`.
- Filter to `category` in `["1.UWT", "2.UWT"]` and `state` in `["upcoming", "ongoing"]`.

#### 2. Stage detail — `var matchcenter`
Rolling ~2-week window of active/nearby races with per-stage detail. Used to enrich the selected race.
- Contains `time.start/end`, `distance`, `location`, `stageType`, `stageNumber`, `stageUrlMap`.
- Joined to `race_calendar` via `edition.url` == `race_calendar[*].url`.
- If the selected race has no matchcenter entry, enrichment fields are `null`.

#### 3. Startlist — Domestique edition page
```
GET {edition_url}startlist/
```
The startlist is embedded as `var edition_data = {...}` in the page HTML.
Edition URL comes directly from `race_calendar`, so no slug derivation is needed.

### Cyclocross: Cyclocross24 + official ChronoRace PDFs

#### 1. Race calendar — Cyclocross24
```
GET https://cyclocross24.com/calendar/
```
Server-rendered HTML calendar covering the current CX season, including `CDM` (World Cup) and `CM` (World Championships).
- Filter rows to `data-race-class` in `["CDM", "CM"]`, exclude cancelled rows, keep strictly `date > today` (Men Elite race day; World Championships `CM` row is dated on the Men Elite race day).
- Map to `Race`: `discipline: "cyclocross"`, `classification: "CDM" | "CM"`, `source_id` = Men Elite numeric race ID (`data-race`, may be null), `edition_url` = Cyclocross24 race hub `https://cyclocross24.com/race/<slug>/`, `state: "upcoming"`.
- CX races have no matchcenter enrichment: `time_start`, `time_end`, `distance`, `location_start`, `location_end`, `stage_type`, `stage_number`, `total_stages` are `null`.

#### 2. Startlist — official ChronoRace PDF via Cyclocross24 race page
For a selected CX race:
1. If `source_id` is missing/null: warn and treat as `unavailable` (no fetch).
2. Fetch `https://cyclocross24.com/race/{source_id}/` (Men Elite race page).
3. Find the `.pdf` link in the page's `Start List` section. No link → startlist not published → `unavailable`.
4. Fetch the PDF bytes and extract Men Elite rider names (`LAST First`) using the zero-dependency positioned-text PDF parser. Substitutes marked `S-` are excluded; multi-category PDFs (World Championships) are filtered to Men Elite.
- Only official PDFs are used; third-party news startlist articles are not used.

---

## Processing logic

1. Fetch the Domestique races page and parse road `race_calendar` + `matchcenter` (UWT upcoming/ongoing).
2. Fetch the Cyclocross24 calendar and parse upcoming non-cancelled `CDM`/`CM` races.
3. Merge road and CX races, sorted by date ascending (stable).
4. If merged list is empty, write empty output (`race_date: null`, `races: []`).
5. Select the next race date using the shared rules: an ongoing multi-stage road race wins (ADR 8/9), otherwise the earliest date `> today`.
6. Collect all races on that date (road and/or CX).
7. For each race, fetch its startlist according to discipline (Domestique edition page or Cyclocross24 race page → official PDF).
8. Match the watchlist using shared normalized matching (`matchRiders`), preserving watchlist order/spelling; set `startlist_status` to `"matched"`, `"no_match"`, or `"unavailable"` (ADR 8).
9. Write `output.json`.

### Error semantics
- Network failures, non-2xx HTTP responses, malformed embedded JSON, and a missing `race_calendar` marker fail the run loudly with a non-zero exit.
- CX calendar fetch/parse failures also fail the run loudly.
- CX race page fetch errors, PDF fetch errors, malformed PDFs, and unsupported ChronoRace PDF layouts fail the run loudly.
- A missing `matchcenter` is tolerated: enrichment fields stay `null` (ADR 9).
- `"unavailable"` means the race is known from the calendar and its startlist is not yet published: for road, the edition page loaded without `edition_data`/`startList`; for CX, no PDF link is present in the `Start List` section, the extracted startlist is empty, or the calendar row has no Men Elite `source_id` (warning logged).

---

## Output

### File
- `output.json` deployed to the `gh-pages` branch via GitHub Pages.

### Schema

```json
{
  "generated_at": "2026-04-10T00:55:54Z",
  "race_date": "2026-04-06",
  "races": [
    {
      "name": "Itzulia Basque Country",
      "date": "2026-04-06",
      "url": "https://www.domestiquecycling.com/en/cycling-races/itzulia-basque-country/2026/startlist/",
      "country": "Spain",
      "discipline": "road",
      "classification": null,
      "time_start": "12:05",
      "time_end": "16:30",
      "distance": 176.2,
      "location_start": "Eibar",
      "location_end": "Eibar",
      "stage_info": "Stage 5 of 6",
      "startlist_status": "no_match",
      "matched_riders": []
    }
  ]
}
```

Cyclocross example (`url` is the Cyclocross24 race page, not a startlist suffix):

```json
{
  "name": "UCI World Cup Besançon",
  "date": "2026-12-29",
  "url": "https://cyclocross24.com/race/besancon/",
  "country": "France",
  "discipline": "cyclocross",
  "classification": "CDM",
  "time_start": null,
  "time_end": null,
  "distance": null,
  "location_start": null,
  "location_end": null,
  "stage_info": null,
  "startlist_status": "matched",
  "matched_riders": ["Thibau Nys"]
}
```

`discipline` is `"road"` or `"cyclocross"`; `classification` is `"CDM"` or `"CM"` for CX and `null` for road. Road `url` is the Domestique startlist page; CX `url` is the Cyclocross24 race page.
`stage_info` is `null` for single-stage races, CX races, or when matchcenter has no entry for the race.
Enrichment fields (`time_start`, `time_end`, `distance`, `location_start`, `location_end`, `stage_info`) are `null` when the race is not yet in the matchcenter window or is a cyclocross race.

When no upcoming races are found:
```json
{
  "generated_at": "2026-04-10T00:00:00Z",
  "race_date": null,
  "races": []
}
```

---

## GitHub Action

- **Trigger**: Daily cron (`0 18 * * *` — 18:00 UTC) and `workflow_dispatch`.
- **Steps**:
  1. Checkout repo.
  2. Set up Node 24 with npm cache (`actions/setup-node@v4`).
  3. `npm ci`.
  4. `npm run build` and `npm test`.
  5. Run `node dist/src/main.js` (writes `output.json`).
  6. Deploy `output.json` to `gh-pages` via `peaceiris/actions-gh-pages`.
- **Runtime**: Node 24 + TypeScript compiled with `tsc`; zero runtime dependencies and no `jq`/`curl` requirement. Dev-only dependencies: `typescript` and `@types/node`, with a committed `package-lock.json`. Tests run offline via built-in `node:test` against fixtures in `test/fixtures/`.

---

## Debug logging

Set `BIKE_BUDDY_DEBUG=1` to enable verbose logging to `debug.log` (including CX calendar/race-page/PDF progress) and dump the raw road
`race_calendar` and `matchcenter` data to `debug_race_calendar.json` and
`debug_matchcenter.json`. Off by default. Can be set in a `.env` file in the repo root
(loaded automatically if present; ignored in CI where the file won't exist).

---

## Out of scope

- UI or frontend beyond the raw JSON endpoint.
- Women's races, or disciplines/categories beyond UWT road, Cyclocross World Cup (`CDM`) and Cyclocross World Championships (`CM`) Men's Elite.
- Non-UWT road races and non-CDM/CM cyclocross races.
- Historical race results.
- Notifications / alerts (Slack, email, etc.).
