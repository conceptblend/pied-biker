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

---

## Phase 3 — TypeScript migration

- [x] Scaffold: `package.json`, `package-lock.json`, `tsconfig.json`, `.gitignore` (`node_modules/`, `dist/`)
- [x] Core: `src/types.ts`, `src/domestique.ts`, `src/select.ts`, `src/build.ts`, `src/fetch.ts`, `src/log.ts`, `src/main.ts` ported with offline fixture tests
- [x] Runtime: GitHub Action updated to Node 24 (`actions/setup-node@v4`, npm cache, `npm ci`, build, test, `node dist/src/main.js`)
- [x] Docs: `README.md`, `REQUIREMENTS.md`, `AGENTS.md`, `TASKS.md` updated for the TypeScript/Node runtime
- [x] Cleanup: legacy shell scripts (`fetch_races.sh`, `fetch_startlist.sh`, `find_next_race.sh`, `test.sh`) removed
