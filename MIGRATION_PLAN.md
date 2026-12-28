# Migration Plan: Shell → TypeScript on Node

Implements [ADR 10](LADRs/10-typescript-node-runtime.md). Goal: same GitHub Action, same `output.json` contract, clearer code and offline tests. Target is small enough to do in one sitting; keep `output.json` parity as the hard checkpoint before deleting the shell scripts.

## Non-goals

- Changing the data source, filtering rules (ADR 9), or date-selection rules (ADR 8).
- Changing the published `output.json` schema, path, deploy branch, or cron.
- Adding a UI, alerting, or third-party runtime libraries.
- Preserving shell as a secondary implementation.

## Target layout

```
package.json            # scripts: build, test, check; devDeps: typescript, @types/node
package-lock.json
tsconfig.json           # strict, NodeNext, outDir dist, rootDir .
src/
  types.ts              # Race, RaceEnrichment, StartlistStatus, Output, OutputRace, etc.
  domestique.ts         # extractEmbeddedJson(page, varName) + parseRacesPage + parseStartlist
  select.ts             # selectNextDate(races, today) (pure)
  build.ts              # buildOutput(...) output shaping (pure)
  fetch.ts              # fetchText(url): explicit HTTP/network errors
  watchlist.ts          # load riders.txt (skip blank lines)
  main.ts               # orchestration, writes output.json, exit codes
  log.ts                # debug logging / dumps honoring BIKE_BUDDY_DEBUG
test/
  fixtures/
    races-page.html     # trimmed real page containing race_calendar + matchcenter
    startlist.html      # trimmed edition page containing edition_data
    empty-startlist.html
    races.html          # existing debug race_calendar/matchcenter JSON usable too
  parse.test.ts
  select.test.ts
  build.test.ts
  startlist.test.ts
  main.test.ts          # orchestration with injected fetch (no network)
```

Test runner: `node --test dist/test/` on compiled output (or run TS directly only if tooling stays simple; tsc emit is the default).

## Phases

### Phase 0 — Record current behavior as fixtures and golden outputs
- [x] Save a trimmed copy of the live `/en/cycling-races/` page (or reuse `debug_race_calendar.json` + `debug_matchcenter.json`) and a real edition `startlist/` page under `test/fixtures/`. Trim to the `<script>` blocks plus surrounding HTML; keep a small representative subset of races and one multi-stage race plus one future race.
- [x] Capture current `./find_next_race.sh` output as a golden `output.json` (or construct the expected JSON for the fixture set) for parity comparison after the port.
- [x] Add fixtures for edge cases already covered in `test.sh`: ongoing multi-stage, ongoing one-day, upcoming-today, future race.

### Phase 1 — Scaffold project
- [x] `npm init`; set `"type": "module"`, scripts: `build` (`tsc`), `test` (`node --test dist/test/`), `check` (`tsc --noEmit`).
- [x] Add `typescript` and `@types/node` as devDependencies; commit `package-lock.json`.
- [x] `tsconfig.json`: `strict: true`, `module`/`moduleResolution` `NodeNext` or `Node16`, `target: ES2023`/`ES2024`, `outDir: dist`, `rootDir: .`, include `src`, `test`.
- [x] Add `node_modules/` and `dist/` to `.gitignore`.

### Phase 2 — Port pure logic with tests first
- [x] `extractEmbeddedJson(html, varName)`: replace `grep`/`sed` line-based extraction. Match `var <name> = {` through the end of the line/object robustly for the fixture format. Return `unknown`/throw descriptive error if absent.
- [x] `parseRacesPage(html)`: returns `{ races: Race[], matchcenter }`; port filtering (`category` in `1.UWT`/`2.UWT`; `state` in `upcoming`/`ongoing`), matchcenter join by `edition.url`, enrichment fields incl. `total_stages` from `stageUrlMap[race.raceId]`. Keep keys like `stage_type` exposed internally for selection rules.
- [x] `selectNextDate(races, today)`: direct port of `select_next_date` semantics. Port the four existing unit cases verbatim.
- [x] `parseStartlist(html)`: `edition_data.startList[].riders[].title`. Return `string[]`; decode JSON safely.
- [x] `buildOutput(...)`: assemble race object exactly as `find_next_race.sh` does (`url` = edition URL + `startlist/`, `stage_info` "Stage N of M" only for multi-stage with `total_stages > 1`, `null` otherwise, statuses per ADR 8).
- [x] Tests: parse fixture → assert filtered/sorted races; enrich/join asserts with and without matchcenter match; end-to-end fixture test asserting full `output.json` equals golden (object equality, key order irrelevant).

### Phase 3 — Port I/O and orchestration
- [x] `fetchText(url)`: `fetch` with timeout; throw on `!res.ok` and network error. No silent empty string.
- [x] `fetchStartlist(url)`: HTTP error → throw. 200 but missing `edition_data`/empty `startList` → empty list, yielding `unavailable` (ADR 8 semantics preserved).
- [x] `main.ts`: load `riders.txt`, fetch races, empty-list short-circuit (`generated_at`, `race_date: null`, `races: []`), select date, process each race on date, matched riders in `riders.txt` order, write `output.json` to repo root (`import.meta.url`-relative or cwd as current scripts do). On unrecoverable fetch/parse error, exit non-zero with error to stderr.
- [x] Preserve `BIKE_BUDDY_DEBUG`: verbose stderr/log output and debug dumps to `debug_*.json` (keep names; debug files ignored by `.gitignore`).
- [x] Tests: inject fake fetch returning fixtures; assert output, `unavailable` vs throw behavior.

### Phase 4 — Wire the GitHub Action and verify in CI
- [x] Update `.github/workflows/update-with-next-race.yml`:
  1. checkout
  2. `actions/setup-node@v4` with `node-version: 24`, `cache: npm`
  3. `npm ci`
  4. `npm run build` and `npm test`
  5. `node dist/src/main.js`
  6. existing stage/deploy steps unchanged
- [x] Run the workflow via `workflow_dispatch`; compare new `output.json` against the shell-produced output for the same day (schema/keys/values).
- [x] Optionally run one parallel deploy cycle with the new path while keeping old scripts present locally (not in the workflow).

### Phase 5 — Remove legacy and update docs
- [x] Delete `fetch_races.sh`, `fetch_startlist.sh`, `find_next_race.sh`, `test.sh` (and old `output.json.example` remains as schema example; update if needed).
- [x] Update `README.md`: workflow diagram/file list/local usage (`npm ci && npm run build && npm test && node dist/src/main.js`).
- [x] Update `REQUIREMENTS.md`: runtime section (Node 24 + TypeScript; no jq/curl requirement; dev-only deps note).
- [x] Update `AGENTS.md`: replace "The shell is your friend" with "Runtime zero dependencies; use the stdlib" and note GitHub Action constraint.
- [x] Update `TASKS.md` with the new structure or mark migration done.

## Acceptance checklist

- [x] `npm ci && npm run build && npm test` passes offline (no network).
- [x] `node dist/src/main.js` writes `output.json` matching the documented schema for a live run; `BIKE_BUDDY_DEBUG=1` still produces `debug.log` + debug JSON dumps.
- [x] One workflow run succeeds end-to-end and publishes to `gh-pages`.
- [x] Fetch failure (bad URL/HTTP 500) makes the run fail rather than emit `unavailable`.
- [x] All four historical `select_next_date` regression cases remain covered by unit tests.
- [x] No shell scripts left; docs and ADRs reference the TypeScript implementation; ADR 1 marked superseded and ADR 10 accepted.

## Risks / open questions

- **HTML extraction robustness**: current `grep -o '...{.*'` assumes the JS var sits on one line. Port should be no worse, and should throw a clear error if the marker vanishes. Consider a minimal JS-object-to-JSON normalization only if fixtures show non-JSON literals (spread, trailing commas, single quotes) — don't add libraries preemptively.
- **Runner Node version**: pin `setup-node` 24 (matches `@types/node` major) so local and CI behavior agree.
- **`edition_data` absent but page 200**: treated as `unavailable` (same as the shell implementation) to avoid breaking before startlists are published; if this starts happening often due to markup changes, tighten by checking for a known page signal. Not blocking.
- **npm cache in Actions**: `cache: npm` needs `package-lock.json` committed — covered in Phase 1.
