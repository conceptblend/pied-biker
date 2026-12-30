# Bike Buddy — Tasks

## Status legend
- [x] done
- [~] in progress
- [ ] todo

---

## Phase 1 — Core implementation

### T1 · Config & watchlist
- [x] `riders.txt` — watchlist, one `firstName lastName` per line

### T2 · Race fetcher
- [x] `src/fetch.ts` + `src/domestique.ts` + `src/select.ts` — fetches the Domestique races page, extracts `race_calendar` and `matchcenter`, and produces enriched races sorted by date
  - Filter `race_calendar` to `category` in `["1.UWT", "2.UWT"]` and `state` in `["upcoming", "ongoing"]`
  - Join `matchcenter` by URL for enrichment (time, distance, location, stage info)
  - Trailing `;` stripped from both JS variables before JSON parsing
  - `selectNextDate` applies the next-race date selection rules (ADR 8)

### T3 · Startlist fetcher
- [x] `src/domestique.ts` (`parseStartlist`) + `src/fetch.ts` — fetches Domestique edition page, extracts rider names from `var edition_data`
  - Output: rider names `firstName lastName`; empty list when the page loads without a published startlist
  - Network/HTTP failures and malformed embedded JSON throw instead of yielding `"unavailable"` (ADR 10)

### T4 · Main orchestrator
- [x] `src/main.ts` — orchestrates T2/T3 with `src/build.ts` and `src/log.ts`, writes `output.json`
  - Selects earliest date from race list
  - Fetches startlist for each race on that date
  - Sets `startlist_status`: `matched`, `no_match`, or `unavailable`
  - Always reports the next race regardless of startlist availability (ADR 8)
  - Loads `.env` if present (for `BIKE_BUDDY_DEBUG`)

### T5 · GitHub Action
- [x] `.github/workflows/update-with-next-race.yml`
  - Daily cron: `0 18 * * *`
  - `workflow_dispatch` for manual runs
  - Steps: checkout → setup Node 24 → `npm ci` → build + test → run `node dist/src/main.js` → deploy `output.json` to `gh-pages`

### T6 · Tests
- [x] `test/` — offline `node:test` suites with fixtures in `test/fixtures/`

---

## Phase 2 — LADRs

- [x] `LADRs/01-shell-only-runtime.md`
- [x] `LADRs/02-uci-api-race-source.md` *(superseded by ADR 7)*
- [x] `LADRs/03-domestique-startlist-extraction.md`
- [x] `LADRs/04-slug-derivation-strategy.md` *(superseded by ADR 7)*
- [x] `LADRs/05-gh-pages-output-delivery.md`
- [x] `LADRs/06-missing-startlist-behavior.md` *(superseded by ADR 8)*
- [x] `LADRs/07-domestique-matchcenter-race-source.md` *(superseded by ADR 9)*
- [x] `LADRs/08-report-next-race-with-status.md`
- [x] `LADRs/09-race-calendar-baseline-matchcenter-enrichment.md`
- [x] `LADRs/10-typescript-node-runtime.md`
- [x] `LADRs/11-cyclocross-support.md`

---

## Phase 3 — TypeScript migration

- [x] Scaffold: `package.json`, `package-lock.json`, `tsconfig.json`, `.gitignore` (`node_modules/`, `dist/`)
- [x] Core: `src/types.ts`, `src/domestique.ts`, `src/select.ts`, `src/build.ts`, `src/fetch.ts`, `src/log.ts`, `src/main.ts` ported with offline fixture tests
- [x] Runtime: GitHub Action updated to Node 24 (`actions/setup-node@v4`, npm cache, `npm ci`, build, test, `node dist/src/main.js`)
- [x] Docs: `README.md`, `REQUIREMENTS.md`, `AGENTS.md`, `TASKS.md` updated for the TypeScript/Node runtime
- [x] Cleanup: legacy shell scripts (`fetch_races.sh`, `fetch_startlist.sh`, `find_next_race.sh`, `test.sh`) removed

---

## Phase 4 — Cyclocross support (CDM + CM)

> Initial implementation used Cyclocross24; its calendar/race-page source layer was superseded in Phase 5 (ADR 12) after GitHub Actions egress received HTTP 403 from cyclocross24.com.

- [x] `src/types.ts` — added `Discipline` (`"road" | "cyclocross"`), `classification`, and `source_id` to `Race`; added `discipline`/`classification` to `OutputRace`; road uses `classification: null`
- [x] `src/cyclocross.ts` — initial `parseCxCalendarPage(html, today)` for Cyclocross24 `/calendar/` (superseded by Phase 5 official-source parsers)
- [x] `src/pdf.ts` + `src/cx-startlist.ts` — zero-dependency positioned-text PDF reader and official ChronoRace startlist parser: `extractStartlistPdfUrl` (programme Participants link or null; updated in Phase 5 to official World Cup race pages) and `parseCxParticipantsPdf` (Men Elite only, substitutes `S-` excluded)
- [x] `src/names.ts` — normalized `normalizeRiderName` + `matchRiders` shared by road and CX; order/case/diacritic/punctuation-insensitive, preserves watchlist order/spelling
- [x] `src/fetch.ts` — added `fetchBytes(url)` with the same timeout/network/non-2xx error semantics as `fetchText`
- [x] `src/main.ts` — fetches road + CX calendars, merges/sorts by date, selects next race across both disciplines; road startlist via Domestique, CX startlist via Cyclocross24 Men Elite race page + official PDF (source layer superseded by Phase 5); failures propagate
- [x] `test/` — offline fixtures for CX calendar, race pages, World Cup and World Championships PDFs; tests for calendar/PDF/name normalization, `fetchBytes`, merged selection, normalized matching through main, unavailable paths, and error propagation
- [x] Docs: `LADRs/11-cyclocross-support.md`, `README.md`, `REQUIREMENTS.md`, `TASKS.md`, `openapi.yaml`, `output.json.example`, discovery notes updated for CX support

---

## Phase 5 — Official CX sources after GitHub egress block

- [x] `LADRs/12-cx-official-sources-after-github-egress-block.md` — documents cyclocross24.com 403 block from Actions, replacement official sources, Worlds PDF candidate convention/risk
- [x] `src/cyclocross.ts` — parses official UCI World Cup `/en/calendar` (`CDM`), selects/parses UCI Worlds discipline/hub/detail pages (`CM`), generates ChronoRace Worlds PDF candidates
- [x] `src/cx-startlist.ts` — `extractStartlistPdfUrl` parses official World Cup race-page `Men Elite` programme Participants PDF link (not Women Elite; null when unpublished)
- [x] `src/fetch.ts` — added `fetchBytesIfPresent(url)` returning null only on 404, throwing on network/other HTTP errors
- [x] `src/types.ts` · `src/main.ts` — optional internal `startlist_pdf_urls` on CM `Race`; main fetches WC calendar, UCI Worlds pages, CDM official race page PDF, CM candidate PDFs; no cyclocross24 URLs remain in production code
- [x] `test/` — official source fixtures (WC calendar/race pages, UCI discipline/hub/detail), tests for year selection, candidate generator (verified 2026 Hulst + 2027 Ostend), fetch helper, merged CDM/CM matched/unavailable/error paths
- [x] Docs: `README.md`, `REQUIREMENTS.md`, `TASKS.md`, `openapi.yaml`, `LADRs/11` note, discovery docs status notes updated to official sources
