# Pied Biker

A daily GitHub Action that finds the next UCI Men's Elite road race (WorldTour)
featuring any rider on a personal watchlist, and publishes the result as a
static JSON file on GitHub Pages.

TypeScript on Node 24 — zero runtime dependencies, no server. See
[CLAUDE.md](CLAUDE.md) for the guiding principles and [REQUIREMENTS.md](REQUIREMENTS.md)
for full functional detail.

## Workflow

```mermaid
sequenceDiagram
    participant Cron as GitHub Actions<br/>(cron: daily 18:00 UTC)
    participant Action as Action steps
    participant Main as src/main.ts
    participant Fetch as src/fetch.ts
    participant Domestique as domestiquecycling.com
    participant Pages as gh-pages branch

    Cron->>Action: run
    Action->>Action: npm ci<br/>npm run build, npm test
    Action->>Main: node dist/src/main.js
    Main->>Fetch: fetchText(/cycling-races/)
    Fetch->>Domestique: GET /en/cycling-races/
    Domestique-->>Fetch: HTML w/ embedded JSON
    Fetch-->>Main: race_calendar + matchcenter HTML
    Main->>Main: parseRacesPage (domestique.ts)<br/>filter 1.UWT/2.UWT, upcoming/ongoing
    Main->>Main: selectNextDate (select.ts)<br/>(ongoing multi-stage wins,<br/>else first date > today)

    loop each race on next_date
        Main->>Fetch: fetchText(EDITION_URL + startlist/)
        Fetch->>Domestique: GET edition page
        Domestique-->>Fetch: HTML w/ embedded startList
        Fetch-->>Main: edition HTML
        Main->>Main: parseStartlist + match against riders.txt<br/>(build.ts → matched / no_match / unavailable)
    end

    Main->>Main: write output.json
    Action->>Pages: copy output.json → _deploy/, deploy
```

## Files

- `riders.txt` — watchlist, one rider name per line (`firstName lastName`, matching Domestique's startlist format)
- `src/main.ts` — orchestrator: fetches the race calendar + matchcenter, picks the next race date, matches riders against its startlist, writes `output.json`
- `src/types.ts` — data model for races, enrichment, startlist status, and the published output
- `src/domestique.ts` — extracts embedded JSON and parses the race calendar, matchcenter, and edition startlist pages
- `src/select.ts` — pure next-race date selection rules
- `src/build.ts` — pure output shaping for the `output.json` schema
- `src/fetch.ts` — HTTP fetch with explicit network/HTTP error handling
- `src/log.ts` — debug logging and JSON dumps honoring `BIKE_BUDDY_DEBUG`
- `test/` — offline `node:test` suites using fixtures in `test/fixtures/`
- `output.json` — generated result, published to the `gh-pages` branch (see [output.json.example](output.json.example) for shape)
- `.github/workflows/update-with-next-race.yml` — the scheduled GitHub Action
- `LADRs/` — lightweight architecture decision records explaining key choices

## Local usage

```sh
npm ci                # install dev tooling (TypeScript, @types/node)
npm run check         # type-check without emitting
npm run build         # compile src/ + test/ to dist/ (dist/src/main.js)
npm test              # run offline node:test suites against fixtures
node dist/src/main.js # writes output.json
```

Compiled output is written to `dist/`; because `tsconfig.json` sets `rootDir:
"."`, the entry point is `dist/src/main.js`.

Set `BIKE_BUDDY_DEBUG=1` in `.env` in the repo root to log verbose progress to
`debug.log` and dump the raw `race_calendar` and `matchcenter` JSON. The `.env`
file is loaded automatically if present.
