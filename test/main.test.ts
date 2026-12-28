/// <reference types="node" />
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RACES_URL, run, type RunDeps } from "../src/main.js";
import type { Output } from "../src/types.js";

const fixture = (name: string): string =>
  readFileSync(
    new URL(`../../test/fixtures/${name}`, import.meta.url),
    "utf8",
  );

const racesPageHtml = fixture("races-page.html");
const startlistHtml = fixture("startlist.html");
const emptyStartlistHtml = fixture("empty-startlist.html");
const missingMarkerHtml = fixture("missing-marker.html");

const VUELTA_STARTLIST_URL =
  "https://www.domestiquecycling.com/en/cycling-races/vuelta-a-espana/2026/startlist/";
const FIXED_NOW = new Date("2026-08-28T18:00:00Z");
const GENERATED_AT = "2026-08-28T18:00:00Z";

type Route = string | Error;

function fakeFetchText(routes: Record<string, Route>): RunDeps["fetchText"] {
  return async (url: string): Promise<string> => {
    if (!(url in routes)) {
      throw new Error(`Unexpected fetch: ${url}`);
    }
    const value = routes[url];
    if (value instanceof Error) {
      throw value;
    }
    return value;
  };
}

async function runWithWatchlist(
  t: { after: (fn: () => Promise<void>) => void },
  watchlist: string,
  routes: Record<string, Route>,
): Promise<{ output: Output; outputFile: string }> {
  const dir = await mkdtemp(join(tmpdir(), "pied-biker-main-"));
  t.after(async () => {
    await rm(dir, { recursive: true, force: true });
  });
  await writeFile(join(dir, "riders.txt"), watchlist, "utf8");

  const output = await run({
    fetchText: fakeFetchText(routes),
    rootDir: dir,
    now: () => FIXED_NOW,
  });

  return {
    output,
    outputFile: await readFile(join(dir, "output.json"), "utf8"),
  };
}

test("matched: selects ongoing Vuelta, matches rider, and writes output.json", async (t) => {
  const { output, outputFile } = await runWithWatchlist(
    t,
    "Tadej Pogacar\n",
    {
      [RACES_URL]: racesPageHtml,
      [VUELTA_STARTLIST_URL]: startlistHtml,
    },
  );

  assert.deepEqual(output, {
    generated_at: GENERATED_AT,
    race_date: "2026-08-22",
    races: [
      {
        name: "Vuelta a España",
        date: "2026-08-22",
        url: VUELTA_STARTLIST_URL,
        country: "Spain",
        discipline: "road",
        classification: null,
        time_start: "12:42",
        time_end: "16:30",
        distance: 171,
        location_start: "Pucol",
        location_end: "Xeraco",
        stage_info: "Stage 8 of 21",
        startlist_status: "matched",
        matched_riders: ["Tadej Pogacar"],
      },
    ],
  });
  assert.deepEqual(JSON.parse(outputFile), output);
  assert.equal(outputFile, `${JSON.stringify(output, null, 2)}\n`);
});

test("no_match: available startlist with no watched riders", async (t) => {
  const { output } = await runWithWatchlist(t, "Not A Rider\n", {
    [RACES_URL]: racesPageHtml,
    [VUELTA_STARTLIST_URL]: startlistHtml,
  });

  assert.equal(output.races.length, 1);
  assert.equal(output.races[0].startlist_status, "no_match");
  assert.deepEqual(output.races[0].matched_riders, []);
});

test("unavailable: empty startlist yields unavailable without failing", async (t) => {
  const { output } = await runWithWatchlist(t, "Tadej Pogacar\n", {
    [RACES_URL]: racesPageHtml,
    [VUELTA_STARTLIST_URL]: emptyStartlistHtml,
  });

  assert.equal(output.races.length, 1);
  assert.equal(output.races[0].startlist_status, "unavailable");
  assert.deepEqual(output.races[0].matched_riders, []);
});

test("unavailable: page without edition_data marker yields unavailable", async (t) => {
  const { output } = await runWithWatchlist(t, "Tadej Pogacar\n", {
    [RACES_URL]: racesPageHtml,
    [VUELTA_STARTLIST_URL]: missingMarkerHtml,
  });

  assert.equal(output.races[0].startlist_status, "unavailable");
  assert.deepEqual(output.races[0].matched_riders, []);
});

test("empty races result writes empty output.json", async (t) => {
  const emptyRacesHtml =
    '<script>var race_calendar = {};</script>' +
    '<script>var matchcenter = {"stages":[],"stageUrlMap":{}};</script>';

  const { output, outputFile } = await runWithWatchlist(t, "Tadej Pogacar\n", {
    [RACES_URL]: emptyRacesHtml,
  });

  assert.deepEqual(output, {
    generated_at: GENERATED_AT,
    race_date: null,
    races: [],
  });
  assert.deepEqual(JSON.parse(outputFile), output);
});

test("failure: startlist fetch error propagates and fails the run", async (t) => {
  await assert.rejects(
    runWithWatchlist(t, "Tadej Pogacar\n", {
      [RACES_URL]: racesPageHtml,
      [VUELTA_STARTLIST_URL]: new Error(
        `GET ${VUELTA_STARTLIST_URL} failed: 500 Internal Server Error`,
      ),
    }),
    new Error(
      `GET ${VUELTA_STARTLIST_URL} failed: 500 Internal Server Error`,
    ),
  );
});

test("failure: races page parse error propagates", async (t) => {
  await assert.rejects(
    runWithWatchlist(t, "Tadej Pogacar\n", {
      [RACES_URL]: "<script>var unrelated_data = {};</script>",
    }),
    /race_calendar/,
  );
});

test("matched_riders follows riders.txt order, not startlist order", async (t) => {
  const { output } = await runWithWatchlist(
    t,
    "Mathieu van der Poel\r\n\r\n  \nTadej Pogacar\n",
    {
      [RACES_URL]: racesPageHtml,
      [VUELTA_STARTLIST_URL]: startlistHtml,
    },
  );

  const race = output.races[0];
  assert.equal(race.startlist_status, "matched");
  assert.deepEqual(race.matched_riders, [
    "Mathieu van der Poel",
    "Tadej Pogacar",
  ]);
});
