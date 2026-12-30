---
date: 2026-12-30
status: accepted
---

# ADR 12: Official Cyclocross Sources After GitHub Egress Block

## Context

ADR 11 wired cyclocross support to `https://cyclocross24.com/calendar/` and to Men Elite race pages on the same host. The scheduled GitHub Action failed with:

```
GET https://cyclocross24.com/calendar/ failed: 403 Forbidden
```

Probing from a real GitHub Actions runner confirmed that `cyclocross24.com` serves an HTTP 403 Cloudflare challenge from GitHub-hosted runner IPs for both calendar and race pages, regardless of URL or User-Agent (including a Chrome UA). It cannot be used from the Action.

The same runner probes showed these official endpoints are reachable without a challenge:

- `https://www.ucicyclocrossworldcup.com` — World Cup calendar, official race pages, and participants PDFs (`200`, nginx).
- `https://www.uci.org` — cyclo-cross discipline page, competition hubs, and competition detail pages (`200`, Cloudflare without challenge).
- `https://chronorace.blob.core.windows.net` — official ChronoRace startlist/entries PDFs (`200`).

The Domestique road source is unaffected.

## Decision

Replace Cyclocross24 entirely with official sources:

### World Cup (CDM) calendar and startlists

- Fetch `https://www.ucicyclocrossworldcup.com/en/calendar` and parse it with `parseWorldCupCalendarPage(html, today)` in `src/cyclocross.ts`.
  - Cards are `.competition-block` elements; date is `.competition-block-date` (`DD/MM/YY`), location is the `<h2>`/`<p>` inside `.competition-block-location`, country is `img.flag[alt]`, and the official race page URL is the `/en/calendar/<season>/<slug>` link.
  - Deduplicate cards by race page URL, drop cancelled cards, and keep strictly `date > today`.
  - Map each card to `Race`: `title` = `UCI World Cup <location>` (HTML entities decoded), `edition_url` = official race page URL, `discipline: "cyclocross"`, `classification: "CDM"`, `state: "upcoming"`, `source_id: null`, all enrichment fields `null`.
- For a selected CDM race, fetch `race.edition_url` (the official race page) and call `extractStartlistPdfUrl(racePageHtml)` (`src/cx-startlist.ts`). It locates the `Men Elite` `.next-race-programma-title` block, inspects only until the next programme title / end of `.next-race-programma-events`, and returns the `Participants` PDF href (or `null` when not yet published). It never returns the Women Elite PDF.
- Fetch the PDF with `fetchBytes` and parse Men Elite names with `parseCxParticipantsPdf` (unchanged ChronoRace parser).

### World Championships (CM) calendar

Three official UCI requests, only when the target-year hub exists:

1. Fetch `https://www.uci.org/discipline/cyclo-cross/27qDl3RfvZBNwx1GhqJTwj?tab=races-results`.
   - Target year: `uciWorldsTargetYear(today)` returns the current year in Jan/Feb, otherwise `year + 1` (a Dec 2026 run targets 2027).
   - `findUciWorldsHubUrl(html, targetYear)` finds `/competition-hub/<year>-uci-cyclo-cross-world-championships/<id>`. If absent, the run has no CM race (not an error).
2. Fetch the hub page; `parseUciWorldsHubPage(html)` extracts the `/competition-details/<year>/CRO/<id>` URL and the host city from `<meta name="description">` (e.g. `Ostend`, nullable).
3. Fetch the detail page; `parseUciWorldsDetailPage(html, { detailsUrl, city })` decodes and parses the entity-encoded JSON in `<div data-component="CompetitionDetailsModule" data-props="...">`:
   - `title` = `competitionDetails.name`, `country` = `competitionDetails.country`, `venue` = `competitionDetails.venue`.
   - `date` = schedule date of the `Men Elite` race (`raceName`/`category`, e.g. `31 Jan 2027` → `2027-01-31`); English month abbreviations are parsed strictly.
   - First schedule item date is the event start date used for Worlds PDF candidate folder naming.
   - Create `Race` with `edition_url` = absolute UCI detail page URL, `discipline: "cyclocross"`, `classification: "CM"`, `state: "upcoming"`, `source_id: null`, all enrichment fields `null`. Include it only when `date > today`.
   - Missing/malformed detail data (no module, invalid JSON, missing schedule/Men Elite) throws loudly.

### World Championships (CM) startlist — best-effort official ChronoRace candidates

The UCI detail page does not link startlist PDFs. Official ChronoRace PDFs live on Azure blob storage with an observed naming convention:

```
https://chronorace.blob.core.windows.net/webresources/<YYYYMMDD>_cro/<code>_cro_me_31_startlist.pdf
```

- Folder `YYYYMMDD_cro` = event first day (2026 Worlds: `20260130_cro`; 2027 Worlds: `20270129_cro`).
- `code` = first three normalized lowercase letters of city/venue (`Hulst` → `hul`; `Ostend` → `ost`, with local alias `oos`; `Wellington Racecourse` → `wel`).
- Verified 2026 Worlds example: `.../20260130_cro/hul_cro_me_31_startlist.pdf` (and `hul_cro_entries.pdf`, our existing multi-category fixture).
- `generateWorldsStartlistPdfUrls({ eventStartDate, city, venue })` produces candidates in order for each code: `_cro_me_31_startlist.pdf`, `_cro_me_startlist.pdf`, `_cro_entries.pdf`. Candidates are stored on the CM `Race` in the optional, non-output field `startlist_pdf_urls`.

For a selected CM race, `src/main.ts` tries candidates in order with new `fetchBytesIfPresent(url)` in `src/fetch.ts`, which returns `null` only on HTTP 404 and throws on other HTTP/network failures. First existing PDF bytes are parsed with `parseCxParticipantsPdf` (works for both Men Elite-only and multi-category entries PDFs). If all candidates are 404, the race is still reported with `startlist_status: "unavailable"`. Non-404 fetch errors and PDF parse/layout errors propagate loudly.

### Failure vs unavailable semantics

- WC calendar fetch/parse, UCI discipline/hub/detail fetch errors, and hub/detail structural parse failures fail the run loudly.
- Missing UCI Worlds hub link for the target year = no CM race (not an error).
- `"unavailable"` for CX means: no Men Elite `Participants` PDF link on the official World Cup race page, no CM candidates or all CM candidates return 404, or an extracted PDF yields no Men Elite riders.
- No Cyclocross24 URLs or constants remain in production code.

## Consequences

- The Action no longer depends on `cyclocross24.com`, which is blocked from GitHub runner IPs.
- CX output `url` is now the official World Cup race page (CDM) or UCI competition detail page (CM).
- Output schema is unchanged; `startlist_pdf_urls` is internal to `Race` and ignored by `buildOutputRace`.
- Offline fixtures/tests cover the official WC calendar, official race page programme parsing (including no-link race pages), UCI year selection/hub/detail parsing, Worlds candidate generation (including verified 2026 Hulst URL), `fetchBytesIfPresent`, CDM/CM matched/unavailable/error paths, and all existing road behavior.
- Known risks:
  - **Worlds candidate naming convention**: 2027 Worlds PDF URLs are best-effort guesses based on the 2026 observation (`20270129_cro`, codes `ost`/`oos`/`wel`, `me_31`/`me`/`entries`). If the organizer uses a different folder, code, or filename, the race will report `unavailable` until the candidate convention is adjusted (or a published link is discovered).
  - **UCI markup/JSON changes**: discipline page hub links, hub meta description, and `CompetitionDetailsModule` data-props shape are third-party page structures; structural changes throw loudly.
  - **World Cup calendar season/markup**: official calendar currently lists the active season; off-season there may be no upcoming CDM races until rounds are published.
  - **Request count**: a CM-targeting run makes 3 UCI page requests plus candidate PDF HEAD-like GETs until 404s/200; when no Worlds hub exists, only 1 UCI request is made.
