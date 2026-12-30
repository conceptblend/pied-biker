/// <reference types="node" />
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  RACES_URL,
  UCI_CX_DISCIPLINE_URL,
  WC_CALENDAR_URL,
  run,
  type RunDeps,
} from "../src/main.js";
import type { Output } from "../src/types.js";

const fixture = (name: string): string =>
  readFileSync(
    new URL(`../../test/fixtures/${name}`, import.meta.url),
    "utf8",
  );

const fixtureBytes = (name: string): Uint8Array =>
  new Uint8Array(
    readFileSync(new URL(`../../test/fixtures/${name}`, import.meta.url)),
  );

const racesPageHtml = fixture("races-page.html");
const startlistHtml = fixture("startlist.html");
const emptyStartlistHtml = fixture("empty-startlist.html");
const missingMarkerHtml = fixture("missing-marker.html");
const wcCalendarHtml = fixture("cx-world-cup-calendar.html");
const wcRacePageZonhoven = fixture("cx-world-cup-race-page.html");
const wcRacePageNoLink = fixture("cx-world-cup-race-page-no-link.html");
const uciDisciplineHtml = fixture("uci-cx-discipline.html");
const uciHubHtml = fixture("uci-worlds-hub.html");
const uciDetailHtml = fixture("uci-worlds-detail.html");
const besanconPdf = fixtureBytes("cx-world-cup-besancon-2026.pdf");
const worldsPdf = fixtureBytes("cx-worlds-hulst-2026.pdf");

const VUELTA_STARTLIST_URL =
  "https://www.domestiquecycling.com/en/cycling-races/vuelta-a-espana/2026/startlist/";
const ZONHOVEN_RACE_PAGE_URL =
  "https://www.ucicyclocrossworldcup.com/en/calendar/2026-2027/zonhoven-4";
const HAMME_RACE_PAGE_URL =
  "https://www.ucicyclocrossworldcup.com/en/calendar/2026-2027/hamme";
const ZONHOVEN_PDF_URL =
  "https://www.ucicyclocrossworldcup.com/storage/programs/file_participants/605/605.pdf?t=1798561860";
const UCI_WORLDS_HUB_URL =
  "https://www.uci.org/competition-hub/2027-uci-cyclo-cross-world-championships/5VLL2BRMbgM6HA3KRXUSyL";
const UCI_WORLDS_DETAIL_URL =
  "https://www.uci.org/competition-details/2027/CRO/74371";
const WORLDS_OST_PDF_URL =
  "https://chronorace.blob.core.windows.net/webresources/20270129_cro/ost_cro_me_31_startlist.pdf";
const FIXED_NOW = new Date("2026-08-28T18:00:00Z");
const GENERATED_AT = "2026-08-28T18:00:00Z";
const EMPTY_WC_CALENDAR = "<div></div>";
const EMPTY_UCI_DISCIPLINE = "<html><body></body></html>";

type Route = string | Error;
type BytesRoute = Uint8Array | Error;
type BytesPresentRoute = Uint8Array | null | Error;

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

function fakeFetchBytes(routes: Record<string, BytesRoute>): RunDeps["fetchBytes"] {
  return async (url: string): Promise<Uint8Array> => {
    if (!(url in routes)) {
      throw new Error(`Unexpected fetchBytes: ${url}`);
    }
    const value = routes[url];
    if (value instanceof Error) {
      throw value;
    }
    return value;
  };
}

function fakeFetchBytesIfPresent(
  routes: Record<string, BytesPresentRoute>,
  fallback: Uint8Array | null,
): RunDeps["fetchBytesIfPresent"] {
  return async (url: string): Promise<Uint8Array | null> => {
    if (!(url in routes)) {
      return fallback;
    }
    const value = routes[url];
    if (value instanceof Error) {
      throw value;
    }
    return value;
  };
}

function roadPageHtml(
  dateStart: string,
  title = "Tour Down Under",
  url = "https://www.domestiquecycling.com/en/cycling-races/tour-down-under/2027/",
): string {
  const calendar = {
    "1": {
      id: 2149511,
      title,
      url,
      dateStart,
      dateEnd: dateStart,
      state: "upcoming",
      category: "2.UWT",
      country: { short: "AU", full: "Australia" },
    },
  };
  return (
    `<script>var race_calendar = ${JSON.stringify(calendar)};</script>` +
    '<script>var matchcenter = {"stages":[],"stageUrlMap":{}};</script>'
  );
}

async function runWithWatchlist(
  t: { after: (fn: () => Promise<void>) => void },
  watchlist: string,
  routes: Record<string, Route>,
  options: {
    now?: Date;
    bytesRoutes?: Record<string, BytesRoute>;
    bytesPresentRoutes?: Record<string, BytesPresentRoute>;
    defaultBytesIfPresent?: Uint8Array | null;
  } = {},
): Promise<{ output: Output; outputFile: string }> {
  const dir = await mkdtemp(join(tmpdir(), "pied-biker-main-"));
  t.after(async () => {
    await rm(dir, { recursive: true, force: true });
  });
  await writeFile(join(dir, "riders.txt"), watchlist, "utf8");

  const output = await run({
    fetchText: fakeFetchText({
      [WC_CALENDAR_URL]: EMPTY_WC_CALENDAR,
      [UCI_CX_DISCIPLINE_URL]: EMPTY_UCI_DISCIPLINE,
      ...routes,
    }),
    fetchBytes: fakeFetchBytes(options.bytesRoutes ?? {}),
    fetchBytesIfPresent: fakeFetchBytesIfPresent(
      options.bytesPresentRoutes ?? {},
      options.defaultBytesIfPresent ?? null,
    ),
    rootDir: dir,
    now: () => options.now ?? FIXED_NOW,
  });

  return {
    output,
    outputFile: await readFile(join(dir, "output.json"), "utf8"),
  };
}

function uciWorldsRoutes(): Record<string, Route> {
  return {
    [UCI_CX_DISCIPLINE_URL]: uciDisciplineHtml,
    [UCI_WORLDS_HUB_URL]: uciHubHtml,
    [UCI_WORLDS_DETAIL_URL]: uciDetailHtml,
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

test("cyclocross matched: merged selection picks earlier CDM race from official World Cup site, PDF startlist", async (t) => {
  const now = new Date("2026-12-30T18:00:00Z");
  const { output, outputFile } = await runWithWatchlist(
    t,
    "Not A Rider\nThibau Nys\nTadej Pogacar\nMichael Vanthourenhout\n",
    {
      // Road race is later than Zonhoven (2027-01-03).
      [RACES_URL]: roadPageHtml("2027-01-19"),
      [WC_CALENDAR_URL]: wcCalendarHtml,
      [ZONHOVEN_RACE_PAGE_URL]: wcRacePageZonhoven,
    },
    {
      now,
      bytesRoutes: {
        [ZONHOVEN_PDF_URL]: besanconPdf,
      },
    },
  );

  assert.deepEqual(output, {
    generated_at: "2026-12-30T18:00:00Z",
    race_date: "2027-01-03",
    races: [
      {
        name: "UCI World Cup Zonhoven",
        date: "2027-01-03",
        url: ZONHOVEN_RACE_PAGE_URL,
        country: "Belgium",
        discipline: "cyclocross",
        classification: "CDM",
        time_start: null,
        time_end: null,
        distance: null,
        location_start: null,
        location_end: null,
        stage_info: null,
        startlist_status: "matched",
        matched_riders: ["Thibau Nys", "Michael Vanthourenhout"],
      },
    ],
  });
  assert.deepEqual(JSON.parse(outputFile), output);
  assert.equal(outputFile, `${JSON.stringify(output, null, 2)}\n`);
});

test("cyclocross World Championships: multi-category PDF via official UCI pages and candidates", async (t) => {
  const now = new Date("2027-01-25T18:00:00Z");
  const { output } = await runWithWatchlist(
    t,
    "Michael Boros\nNot A Rider\nMathieu van der Poel\n",
    {
      [RACES_URL]: roadPageHtml("2027-02-15", "UAE Tour"),
      ...uciWorldsRoutes(),
    },
    {
      now,
      bytesPresentRoutes: {
        [WORLDS_OST_PDF_URL]: worldsPdf,
      },
      defaultBytesIfPresent: null,
    },
  );

  assert.equal(output.generated_at, "2027-01-25T18:00:00Z");
  assert.equal(output.race_date, "2027-01-31");
  assert.equal(output.races.length, 1);
  const race = output.races[0];
  assert.equal(race.name, "2027 UCI Cyclo-cross World Championships");
  assert.equal(race.url, UCI_WORLDS_DETAIL_URL);
  assert.equal(race.country, "Belgium");
  assert.equal(race.discipline, "cyclocross");
  assert.equal(race.classification, "CM");
  assert.equal(race.stage_info, null);
  assert.equal(race.startlist_status, "matched");
  assert.deepEqual(race.matched_riders, [
    "Michael Boros",
    "Mathieu van der Poel",
  ]);
});

test("cyclocross unavailable: official race page without a Men Elite PDF link yields unavailable", async (t) => {
  const now = new Date("2027-01-18T18:00:00Z");
  const { output, outputFile } = await runWithWatchlist(
    t,
    "Thibau Nys\n",
    {
      [RACES_URL]: roadPageHtml("2027-02-15", "UAE Tour"),
      [WC_CALENDAR_URL]: wcCalendarHtml,
      [HAMME_RACE_PAGE_URL]: wcRacePageNoLink,
    },
    { now },
  );

  assert.equal(output.race_date, "2027-01-23");
  const race = output.races[0];
  assert.equal(race.name, "UCI World Cup Hamme");
  assert.equal(race.country, "Belgium");
  assert.equal(race.discipline, "cyclocross");
  assert.equal(race.classification, "CDM");
  assert.equal(race.url, HAMME_RACE_PAGE_URL);
  assert.equal(race.stage_info, null);
  assert.equal(race.startlist_status, "unavailable");
  assert.deepEqual(race.matched_riders, []);
  assert.deepEqual(JSON.parse(outputFile), output);
});

test("cyclocross unavailable: Worlds with all candidate PDFs missing (404) is still reported", async (t) => {
  const now = new Date("2027-01-25T18:00:00Z");
  const { output } = await runWithWatchlist(
    t,
    "Mathieu van der Poel\n",
    {
      [RACES_URL]: roadPageHtml("2027-02-15", "UAE Tour"),
      ...uciWorldsRoutes(),
    },
    {
      now,
      defaultBytesIfPresent: null,
    },
  );

  assert.equal(output.race_date, "2027-01-31");
  assert.equal(output.races.length, 1);
  const race = output.races[0];
  assert.equal(race.name, "2027 UCI Cyclo-cross World Championships");
  assert.equal(race.url, UCI_WORLDS_DETAIL_URL);
  assert.equal(race.classification, "CM");
  assert.equal(race.startlist_status, "unavailable");
  assert.deepEqual(race.matched_riders, []);
});

test("failure: Worlds startlist non-404 fetch error propagates", async (t) => {
  const now = new Date("2027-01-25T18:00:00Z");
  const error = new Error(
    `GET ${WORLDS_OST_PDF_URL} failed: 500 Internal Server Error`,
  );

  await assert.rejects(
    runWithWatchlist(
      t,
      "Mathieu van der Poel\n",
      {
        [RACES_URL]: roadPageHtml("2027-02-15", "UAE Tour"),
        ...uciWorldsRoutes(),
      },
      {
        now,
        bytesPresentRoutes: {
          [WORLDS_OST_PDF_URL]: error,
        },
      },
    ),
    error,
  );
});

test("failure: CX startlist PDF fetch error propagates", async (t) => {
  const now = new Date("2026-12-30T18:00:00Z");
  const error = new Error(
    `GET ${ZONHOVEN_PDF_URL} failed: 503 Service Unavailable`,
  );

  await assert.rejects(
    runWithWatchlist(
      t,
      "Thibau Nys\n",
      {
        [RACES_URL]: roadPageHtml("2027-01-19"),
        [WC_CALENDAR_URL]: wcCalendarHtml,
        [ZONHOVEN_RACE_PAGE_URL]: wcRacePageZonhoven,
      },
      {
        now,
        bytesRoutes: { [ZONHOVEN_PDF_URL]: error },
      },
    ),
    error,
  );
});

test("failure: malformed CX startlist PDF bytes propagate parse error", async (t) => {
  const now = new Date("2026-12-30T18:00:00Z");

  await assert.rejects(
    runWithWatchlist(
      t,
      "Thibau Nys\n",
      {
        [RACES_URL]: roadPageHtml("2027-01-19"),
        [WC_CALENDAR_URL]: wcCalendarHtml,
        [ZONHOVEN_RACE_PAGE_URL]: wcRacePageZonhoven,
      },
      {
        now,
        bytesRoutes: { [ZONHOVEN_PDF_URL]: new Uint8Array([1, 2, 3]) },
      },
    ),
    /Invalid PDF/,
  );
});

test("failure: CX race page fetch error propagates", async (t) => {
  const now = new Date("2026-12-30T18:00:00Z");

  await assert.rejects(
    runWithWatchlist(
      t,
      "Thibau Nys\n",
      {
        [RACES_URL]: roadPageHtml("2027-01-19"),
        [WC_CALENDAR_URL]: wcCalendarHtml,
        [ZONHOVEN_RACE_PAGE_URL]: new Error(
          `GET ${ZONHOVEN_RACE_PAGE_URL} failed: 500 Internal Server Error`,
        ),
      },
      { now },
    ),
    new Error(
      `GET ${ZONHOVEN_RACE_PAGE_URL} failed: 500 Internal Server Error`,
    ),
  );
});

test("failure: CX calendar fetch error propagates", async (t) => {
  const error = new Error(
    `GET ${WC_CALENDAR_URL} failed: 500 Internal Server Error`,
  );

  await assert.rejects(
    runWithWatchlist(t, "Tadej Pogacar\n", {
      [RACES_URL]: roadPageHtml("2027-01-19"),
      [WC_CALENDAR_URL]: error,
    }),
    error,
  );
});

test("failure: UCI CX discipline fetch error propagates", async (t) => {
  const error = new Error(
    `GET ${UCI_CX_DISCIPLINE_URL} failed: 500 Internal Server Error`,
  );

  await assert.rejects(
    runWithWatchlist(t, "Tadej Pogacar\n", {
      [RACES_URL]: roadPageHtml("2027-01-19"),
      [UCI_CX_DISCIPLINE_URL]: error,
    }),
    error,
  );
});

test("road race earlier than CX race is selected over cyclocross", async (t) => {
  const now = new Date("2026-12-30T18:00:00Z");
  const roadUrl =
    "https://www.domestiquecycling.com/en/cycling-races/tour-down-under/2027/";
  const startlistUrl = `${roadUrl}startlist/`;

  const { output } = await runWithWatchlist(
    t,
    "Tadej Pogacar\n",
    {
      // Earlier than the next CX race on the fixture (Zonhoven, 2027-01-03).
      [RACES_URL]: roadPageHtml("2026-12-31", "Tour Down Under", roadUrl),
      [WC_CALENDAR_URL]: wcCalendarHtml,
      [startlistUrl]: startlistHtml,
    },
    { now },
  );

  assert.equal(output.race_date, "2026-12-31");
  assert.equal(output.races.length, 1);
  const race = output.races[0];
  assert.equal(race.name, "Tour Down Under");
  assert.equal(race.discipline, "road");
  assert.equal(race.classification, null);
  assert.equal(race.url, startlistUrl);
  assert.equal(race.startlist_status, "matched");
  assert.deepEqual(race.matched_riders, ["Tadej Pogacar"]);
});
