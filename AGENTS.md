## Purpose

This repo (working title "Pied Biker") is for a simple tool that extracts information about upcoming UCI road racing events (UWT) and cyclocross World Cup / World Championships events (CDM/CM) and publishes the next event with preferred riders in it.

### Principles

- Use only what we need; nothing more. Don't import libraries when there's an easier way.
- Keep it simple, really simple.
- Runtime zero dependencies — modern Node stdlib (fetch, test runner) is enough; keep dev tooling minimal.

## Constraints

- TypeScript on Node 24, compiled with `tsc`; no runtime dependencies.
- Make the whole thing run as a github action.
