# Pied Biker

A daily GitHub Action that finds the next UCI Men's Elite road race (UWT) or
cyclocross World Cup / World Championships race (`CDM`/`CM`) featuring any
rider on a personal watchlist, and publishes the result as a static JSON file
on GitHub Pages.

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
    participant WC as ucicyclocrossworldcup.com
    participant UCI as uci.org
    participant PDF as Official CX PDF host
    participant Pages as gh-pages branch

    Cron->>Action: run
    Action->>Action: npm ci<br/>npm run build, npm test
    Action->>Main: node dist/src/main.js
    Main->>Fetch: fetchText(/cycling-races/)
    Fetch->>Domestique: GET /en/cycling-races/
    Domestique-->>Fetch: HTML w/ embedded JSON
    Fetch-->>Main: race_calendar + matchcenter HTML
    Main->>Main: parseRacesPage (domestique.ts)<br/>filter 1.UWT/2.UWT, upcoming/ongoing
    Main->>Fetch: fetchText(ucicyclocrossworldcup /en/calendar)
    Fetch->>WC: GET /en/calendar
    WC-->>Fetch: World Cup calendar HTML
    Fetch-->>Main: HTML
    Main->>Main: parseWorldCupCalendarPage (cyclocross.ts)<br/>filter upcoming CDM, dedupe
    Main->>Fetch: fetchText(UCI CX discipline page)
    Fetch->>UCI: GET /discipline/cyclo-cross/...
    UCI-->>Fetch: discipline HTML with competition hubs
    Fetch-->>Main: HTML
    Main->>Main: findUciWorldsHubUrl(targetYear)
    opt next World Championships hub exists
        Main->>Fetch: fetchText(hub) then fetchText(detail)
        Fetch->>UCI: GET /competition-hub/... then /competition-details/...
        UCI-->>Fetch: hub + detail HTML (CompetitionDetailsModule JSON)
        Fetch-->>Main: HTML
        Main->>Main: parseUciWorldsDetailPage → CM Race + PDF candidates
    end
    Main->>Main: merge road + CX, sort by date<br/>selectNextDate (select.ts)<br/>(ongoing multi-stage wins,<br/>else first date > today)

    loop each race on next_date
        alt road race
            Main->>Fetch: fetchText(EDITION_URL + startlist/)
            Fetch->>Domestique: GET edition startlist page
            Domestique-->>Fetch: HTML w/ embedded startList
            Fetch-->>Main: edition HTML
            Main->>Main: parseStartlist
        else cyclocross World Cup (CDM)
            Main->>Fetch: fetchText(race.edition_url)
            Fetch->>WC: GET official race page
            WC-->>Fetch: race page HTML
            Fetch-->>Main: HTML
            Main->>Main: extractStartlistPdfUrl (cx-startlist.ts)<br/>Men Elite Participants link
            Main->>Fetch: fetchBytes(pdfUrl)
            Fetch->>PDF: GET official ChronoRace PDF
            PDF-->>Fetch: PDF bytes
            Fetch-->>Main: Uint8Array
            Main->>Main: parseCxParticipantsPdf (cx-startlist.ts + pdf.ts)
        else cyclocross World Championships (CM)
            Main->>Fetch: fetchBytesIfPresent(candidate URLs in order)
            Fetch->>PDF: GET ChronoRace blob PDF (null on 404)
            PDF-->>Fetch: PDF bytes
            Fetch-->>Main: Uint8Array | null
            Main->>Main: parseCxParticipantsPdf (first 200 PDF)
        end
        Main->>Main: matchRiders(watchlist, startlist) (names.ts)<br/>build.ts → matched / no_match / unavailable
    end

    Main->>Main: write output.json
    Action->>Pages: copy output.json → _deploy/, deploy
```

## Files

- `riders.txt` — watchlist, one rider name per line (`firstName lastName`; normalized for case, diacritics, punctuation and name order when matching, and reported in this spelling/order)
- `src/main.ts` — orchestrator: fetches the Domestique road calendar, official UCI World Cup calendar, and official UCI Worlds pages, merges them, picks the next race date, fetches the matching startlist (Domestique HTML or official CX PDF), matches riders, writes `output.json`
- `src/types.ts` — data model for races, enrichment, startlist status, discipline/classification, and the published output (plus internal CM `startlist_pdf_urls` candidates)
- `src/domestique.ts` — extracts embedded JSON and parses the road race calendar, matchcenter, and edition startlist pages
- `src/cyclocross.ts` — parses the official UCI World Cup calendar (`CDM`), selects/parses the official UCI Worlds hub and detail pages (`CM`), and generates official ChronoRace Worlds PDF candidate URLs
- `src/cx-startlist.ts` — finds the Men Elite Participants PDF link on an official World Cup race page and extracts Men Elite rider names from ChronoRace PDFs
- `src/pdf.ts` — zero-dependency positioned-text PDF reader used for CX startlist PDFs
- `src/names.ts` — rider name normalization and watchlist matching for all races
- `src/select.ts` — pure next-race date selection rules
- `src/build.ts` — pure output shaping for the `output.json` schema (discipline-aware race URL)
- `src/fetch.ts` — HTTP `fetchText` / `fetchBytes` / `fetchBytesIfPresent` with explicit network/HTTP error handling (`fetchBytesIfPresent` returns null only on 404)
- `src/log.ts` — debug logging and JSON dumps honoring `BIKE_BUDDY_DEBUG`
- `test/` — offline `node:test` suites using fixtures in `test/fixtures/`
- `output.json` — generated result, published to the `gh-pages` branch (see [output.json.example](output.json.example) for shape)
- `.github/workflows/update-with-next-race.yml` — the scheduled GitHub Action
- `LADRs/` — lightweight architecture decision records explaining key choices (CX support: [LADR 11](LADRs/11-cyclocross-support.md); official CX sources: [LADR 12](LADRs/12-cx-official-sources-after-github-egress-block.md))

## Local usage

```sh
npm ci                # install dev tooling (TypeScript, @types/node)
npm run check         # type-check without emitting
npm run build         # compile src/ + test/ to dist/ (dist/src/main.js)
npm test              # run offline node:test suites against fixtures
node dist/src/main.js # fetches road + CX sources, writes output.json
```

Compiled output is written to `dist/`; because `tsconfig.json` sets `rootDir:
"."`, the entry point is `dist/src/main.js`.

Set `BIKE_BUDDY_DEBUG=1` in `.env` in the repo root to log verbose progress to
`debug.log` and dump the raw `race_calendar` and `matchcenter` JSON. The `.env`
file is loaded automatically if present.
