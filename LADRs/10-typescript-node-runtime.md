---
date: 2026-12-28
status: accepted
---

# ADR 10: TypeScript on Node as Runtime

Supersedes ADR 1.

## Context

ADR 1 chose shell + `curl` + `jq` to avoid runtime setup in a GitHub Action. The tool has since grown to join two embedded datasets, merge enrichment fields, select the next race with stateful rules (ADR 8, ADR 9), and match a watchlist against startlists. In shell this became a single pipeline of `grep`/`sed` extraction, repeated stringly-typed `jq --arg`/`--argjson` reassembly, and one testable function reachable only via a `BASH_SOURCE` guard.

The maintainability costs are not just syntax:

- Data shapes are implicit. Every field of a race is re-extracted through `jq -r '.x'`, and output construction is a 14-flag `jq` call. A schema change has no compile-time surface.
- Parsing and fetching are entangled with orchestration. The only offline test covers `select_next_date`; everything else hits the live site, so the suite is flaky and cannot catch parser regressions.
- Failure modes are collapsed. `fetch_startlist.sh` returns empty output for a network error, an HTTP error, a changed page structure, and a genuinely unpublished startlist. The caller reports all of them as `startlist_status: "unavailable"`, which silently hides breakage (ADR 8 defines `unavailable` as "not yet published").

At the same time, the original advantage of ADR 1 has mostly evaporated: `ubuntu-latest` ships with Node already, and a pinned `actions/setup-node` step is one line and more reproducible than relying on the runner's system bash/jq.

## Decision

Port the tool to **TypeScript on Node 24**, compiled with `tsc`, keeping **zero runtime dependencies**:

- HTTP via built-in `fetch`; JSON via `JSON.parse`; tests via built-in `node:test`; logging to stdout/stderr (debug dumps retained).
- Dev-only dependencies: `typescript` and `@types/node`. Package manager: `npm` with a committed `package-lock.json`.
- GitHub Action pins Node 24 via `actions/setup-node@v4`, runs `npm ci`, `npm run build`, `npm test`, then `node dist/src/main.js`. Deploy of `output.json` to `gh-pages` is unchanged.
- The port also makes the structural changes that motivate it:
  - Separate pure functions from I/O: `extractEmbeddedJson`, `parseRacesPage` (calendar + matchcenter), `parseStartlist`, `selectNextDate`, `buildOutput`; thin entry point in `main.ts`.
  - An explicit data model in `src/types.ts` covering calendar entries, matchcenter stages, enrichment fields, `StartlistStatus`, and the published `Output`/`OutputRace` schema from `REQUIREMENTS.md`.
  - Checked-in HTML/JSON fixtures with offline tests for parsing, filtering, date selection, and output shaping. A separate optional live smoke test remains for manual use.
  - Explicit error semantics: network/HTTP failures and malformed embedded JSON fail the run (non-zero exit) instead of masquerading as `"unavailable"`. A missing `race_calendar` also fails the run; a missing `matchcenter` is tolerated (enrichment stays `null`, per ADR 9). An edition page that loads without a published startlist (absent `edition_data`, missing/empty `startList`) still yields `"unavailable"`, preserving ADR 8 behavior.
- Output contract (`output.json` path, field names, null rules, status values) is unchanged.

## Consequences

- Data flow and the output schema are expressible as types; refactors get compiler feedback.
- Tests can run offline and deterministically against fixtures; a parser break is caught in CI before deploy.
- Real fetch/parse failures surface as failed workflow runs instead of silently wrong "unavailable" output.
- Adds tooling the repo did not have: `package.json`, `tsconfig.json`, `package-lock.json`, a `node_modules`-ignoring `.gitignore`, and a build/test step in the workflow. Still no runtime package install and no third-party runtime library.
- Shell scripts (`fetch_races.sh`, `fetch_startlist.sh`, `find_next_race.sh`, `test.sh`) are removed at the end of migration (see `MIGRATION_PLAN.md`), after parity is verified.
- `AGENTS.md` principle "The shell is your friend" is replaced by "Runtime zero dependencies; modern stdlib is enough" so guidance matches reality.
