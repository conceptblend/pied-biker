---
date: 2026-12-28
status: accepted
---

# ADR 11: Cyclocross World Cup and World Championships Support

> **Source update:** The Cyclocross24 calendar/race-page source described below was blocked with HTTP 403 from GitHub Actions runner IPs and has been replaced by official UCI / UCI World Cup sources. See [ADR 12](12-cx-official-sources-after-github-egress-block.md) for the active source decisions; the rest of this ADR is retained for historical context.

## Context

The tool originally reported only UCI Men's Elite UWT road races sourced from Domestique. The user asked to also cover Men's Elite cyclocross World Cup (`CDM`) and World Championships (`CM`) races, using the same next-race selection and watchlist matching as road.

Discovery (`DISCOVERY_CX_CALENDAR.md`, `DISCOVERY_CX_STARTLIST.md`) established that Domestique has no cyclocross calendar or race pages, ProCyclingStats and several news sites are behind Cloudflare challenges, and Cyclocross24 serves a plain-HTML season calendar covering both `CDM` and `CM` with Men Elite race IDs and links to startlists. Pre-race startlists are published as official ChronoRace PDFs linked from the Cyclocross24 Men Elite race page; third-party news articles exist but appear later and were not chosen.

The user decided:

- Use `https://cyclocross24.com/calendar/` as the CX calendar source.
- Use **official ChronoRace startlist PDFs only**, discovered through the Cyclocross24 Men Elite race page.
- Merge CX races with road races into one chronological next-race selection using the existing statuses and ADR 8 semantics.
- Normalize rider matching for all races (order-, case-, punctuation- and diacritic-insensitive), preserving watchlist order and spelling in `matched_riders`.

## Decision

### Calendar

Fetch `https://cyclocross24.com/calendar/` with `fetchText` and parse it with `parseCxCalendarPage(html, today)` in `src/cyclocross.ts`:

- Keep rows with `data-race-class` `CDM` or `CM`, Men Elite race day (the World Championships `CM` row is dated on the Men Elite race day, e.g. `2027-01-31`).
- Exclude cancelled rows and rows with `date <= today` (strictly future, consistent with road).
- Map each row to the shared `Race` model: `discipline: "cyclocross"`, `classification: "CDM" | "CM"`, `source_id` = Men Elite numeric race ID (`data-race`, nullable), `edition_url` = `https://cyclocross24.com/race/<slug>/`, `state: "upcoming"`, `stage_type: null`, and all enrichment/time/location fields `null`.
- Filtering to upcoming non-cancelled `CDM`/`CM` rows is done by the parser; the calendar source is not amended for off-season rollover.

### Startlists (official PDFs only)

For a selected CX race in `src/main.ts`:

1. If `source_id` is missing/null, log a warning and treat the startlist as unpublished (`[]` → `unavailable`) without fetching a race page.
2. Fetch `https://cyclocross24.com/race/<source_id>/` with `fetchText` and call `extractStartlistPdfUrl(racePageHtml)` (`src/cx-startlist.ts`), which looks for a `.pdf` link inside the race page's `Start List` section and returns `null` when no startlist is published yet.
3. If no PDF URL is present, the startlist is `[]` (`unavailable`), not an error.
4. Otherwise fetch the PDF bytes with a new `fetchBytes(url)` in `src/fetch.ts` (same timeout, non-2xx and network error semantics as `fetchText`) and parse them with `parseCxParticipantsPdf(bytes)`.

The zero-dependency PDF reader lives in `src/pdf.ts` (PDF object/stream parsing, `FlateDecode`/Form XObject handling, CID/Identity-H `ToUnicode` CMaps, positioned text chunks) and `src/cx-startlist.ts` (locates the ChronoRace table header, extracts `LAST First` names per column, and keeps only Men Elite pages/categories in multi-category PDFs such as World Championships). Substitutes marked `S-` are excluded. Only the ChronoRace layout used by these PDFs is supported; unsupported layouts and malformed PDFs throw clear errors.

### Merged pipeline and selection

- Fetch the Domestique road page and parse the road calendar as before.
- Fetch the Cyclocross24 calendar and parse it.
- Merge both `Race[]` arrays and sort by date ascending (stable; road entries precede CX entries on the same date).
- If the merged list is empty, write the existing empty output (`race_date: null`, `races: []`).
- Run the existing `selectNextDate(races, today)` rules over the merged list: an ongoing multi-stage road race wins; otherwise the earliest date `> today`. Report all races (road or CX) on that date.
- For each race, obtain the startlist by discipline and apply the existing status logic: empty startlist → `unavailable`; non-empty → `matched` if at least one watched rider matches, else `no_match`.

### Name matching

`matchRiders(watchlist, startlist)` and `normalizeRiderName(raw)` in `src/names.ts` are used for **all** races, road and cyclocross. Normalization strips leading bib numbers and trailing `(Country)`, removes diacritics via NFD, lowercases, converts punctuation to spaces, and sorts tokens so `LAST First` and `First Last` compare equal. `matched_riders` keeps the watchlist's original order and spelling. This is a slight broadening of existing road matching semantics (accepted as safer and consistent).

### Output

Every race object in `output.json` now includes:

- `discipline`: `"road"` or `"cyclocross"`.
- `classification`: `"CDM"` or `"CM"` for CX; `null` for road.

Existing fields behave as before, with discipline-aware URLs:

- Road: `url` is `${edition_url}startlist/`.
- Cyclocross: `url` is the Cyclocross24 race page (`edition_url`, no `startlist/` suffix).
- CX enrichment fields (`time_start`, `time_end`, `distance`, `location_start`, `location_end`) are `null`; `stage_info` is `null` for CX races.

### Failure vs unavailable semantics

- Failing to fetch or parse either calendar fails the run loudly (non-zero exit), including CX calendar fetch/parse errors even if road data was fine.
- CX race page fetch/non-2xx, PDF fetch/non-2xx, malformed PDFs, and unsupported PDF layout all fail the run loudly.
- `"unavailable"` is reserved for published-calendar races whose startlist is not yet available: no PDF link in the race page's `Start List` section, an empty extracted startlist, or a CX race missing `source_id` (warning logged). A race with `unavailable` is still reported (ADR 8).

## Consequences

- The tool now reports the next chronological UCI Men's Elite road or CX (`CDM`/`CM`) race, with one unified status contract and watchlist matching path.
- Output schema is additive: consumers gain `discipline` and `classification`; existing fields for road are unchanged. `openapi.yaml`, `REQUIREMENTS.md`, `README.md`, examples and tests are updated accordingly.
- Still zero runtime dependencies: PDF parsing uses Node's built-in `zlib` plus a small positioned-text PDF reader.
- Offline tests cover CX calendar parsing, PDF extraction, `fetchBytes`, merged selection, normalized matching, Worlds multi-category PDFs, unavailable/empty races and error propagation.
- Known risks:
  - **Worlds 2027 PDF format unverified**: tests validate the Hulst 2026 multi-category ChronoRace PDF fixture, but the 2027 Oostende PDF may use a changed layout; a layout change will fail the run loudly rather than produce wrong names.
  - **Calendar season rollover / off-season**: `cyclocross24.com/calendar/` currently serves the current `2026-2027` season and a future season URL may not exist until the site creates it. After the season's last `CM` race, CX contributes no races until the next season's calendar appears; the merged selection then reports the next road race, or empty output if neither source has upcoming races.
  - **Source availability**: Cyclocross24, official World Cup/ChronoRace PDF hosts, and Domestique can be unavailable, rate-limited or change markup. There is no cache, retry or fallback source; failures propagate.
  - **PDF parser scope**: limited to the ChronoRace table layout (positioned text, table header, Men Elite category detection, `S-` substitutes). Encrypted PDFs, unsupported filters, or other startlist generators are not supported and throw.
  - **Date semantics**: like road, CX calendar filtering is strict `date > today`, so a race-day 18:00 UTC run excludes that day's already-started CX race.
  - **Token-sorted name matching**: theoretically two different riders with identical token sets collide (negligible in this domain); diacritics are stripped for comparison, which can merge distinct names differing only by diacritics.
