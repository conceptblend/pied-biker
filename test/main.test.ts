/// <reference types="node" />
import { mock, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  CX_CALENDAR_URL,
  RACES_URL,
  cxRacePageUrl,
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
const cxCalendarHtml = fixture("cx-calendar.html");
const cxRacePage18705 = fixture("cx-race-page-18705.html");
const cxRacePage18829 = fixture("cx-race-page-18829.html");
const besanconPdf = fixtureBytes("cx-world-cup-besancon-2026.pdf");
const worldsPdf = fixtureBytes("cx-worlds-hulst-2026.pdf");

const VUELTA_STARTLIST_URL =
  "https://www.domestiquecycling.com/en/cycling-races/vuelta-a-espana/2026/startlist/";
const BESANCON_PDF_URL =
  "https://www.ucicyclocrossworldcup.com/storage/programs/file_participants/597/597.pdf?t=1798100162";
const WORLDS_RACE_PAGE_URL = "https://cyclocross24.com/race/world-championships/";
const WORLDS_PDF_URL = "https://chronorace.test/2027/oostende-men-elite.pdf";
const FIXED_NOW = new Date("2026-08-28T18:00:00Z");
const GENERATED_AT = "2026-08-28T18:00:00Z";
const EMPTY_CX_CALENDAR = "<ul></ul>";

type Route = string | Error;
type BytesRoute = Uint8Array | Error;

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

function cxCalendarRow(options: {
  date: string;
  className: string;
  title: string;
  slug: string;
  country?: string;
  countryCode?: string;
  sourceId?: string | null;
}): string {
  const country = options.country ?? "Belgium";
  const countryCode = options.countryCode ?? "BE";
  const sourceIdAttr =
    options.sourceId === null
      ? ""
      : ` data-race='${options.sourceId ?? "99999"}'`;
  return `
    <li class='cx-cal-row' data-race-class='${options.className}' data-race-country='${countryCode}'>
      <time datetime='${options.date}'>${options.date}</time>
      <img class='flag bs16' alt='${country}' src='/images/flag/${country}.png'>
      <a href='/race/${options.slug}/'><div class='cx-cal-truncate'>${options.title}</div></a>
      <div class='cx-cal-class'>${options.className}</div>
      <div class='cx-cal-winner'${sourceIdAttr}></div>
    </li>`;
}

async function runWithWatchlist(
  t: { after: (fn: () => Promise<void>) => void },
  watchlist: string,
  routes: Record<string, Route>,
  options: {
    now?: Date;
    bytesRoutes?: Record<string, BytesRoute>;
  } = {},
): Promise<{ output: Output; outputFile: string }> {
  const dir = await mkdtemp(join(tmpdir(), "pied-biker-main-"));
  t.after(async () => {
    await rm(dir, { recursive: true, force: true });
  });
  await writeFile(join(dir, "riders.txt"), watchlist, "utf8");

  const output = await run({
    fetchText: fakeFetchText({
      [CX_CALENDAR_URL]: EMPTY_CX_CALENDAR,
      ...routes,
    }),
    fetchBytes: fakeFetchBytes(options.bytesRoutes ?? {}),
    rootDir: dir,
    now: () => options.now ?? FIXED_NOW,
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

test("cyclocross matched: merged selection picks earlier CDM race, official PDF startlist, normalized watchlist order", async (t) => {
  const now = new Date("2026-12-28T18:00:00Z");
  const { output, outputFile } = await runWithWatchlist(
    t,
    "Not A Rider\nThibau Nys\nTadej Pogacar\nMichael Vanthourenhout\n",
    {
      // Road race is later than Besançon (2026-12-29).
      [RACES_URL]: roadPageHtml("2027-01-19"),
      [CX_CALENDAR_URL]: cxCalendarHtml,
      [cxRacePageUrl("18705")]: cxRacePage18705,
    },
    {
      now,
      bytesRoutes: {
        [BESANCON_PDF_URL]: besanconPdf,
      },
    },
  );

  assert.deepEqual(output, {
    generated_at: "2026-12-28T18:00:00Z",
    race_date: "2026-12-29",
    races: [
      {
        name: "UCI World Cup Besançon",
        date: "2026-12-29",
        url: "https://cyclocross24.com/race/besancon/",
        country: "France",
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

test("cyclocross World Championships: multi-category PDF through main with normalized LAST First matching", async (t) => {
  const now = new Date("2027-01-25T18:00:00Z");
  const worldsCalendarHtml = `<ul>${cxCalendarRow({
    date: "2027-01-31",
    className: "CM",
    title: "UCI World Championships Oostende",
    slug: "world-championships",
    country: "Belgium",
    countryCode: "BE",
    sourceId: "18829",
  })}</ul>`;
  const worldsRacePageHtml = `
    <div>
      <h3>Start List</h3>
      <div><a href='${WORLDS_PDF_URL}'>Start List</a></div>
    </div>`;

  const { output } = await runWithWatchlist(
    t,
    "Michael Boros\nNot A Rider\nMathieu van der Poel\n",
    {
      [RACES_URL]: roadPageHtml("2027-02-15", "UAE Tour"),
      [CX_CALENDAR_URL]: worldsCalendarHtml,
      [cxRacePageUrl("18829")]: worldsRacePageHtml,
    },
    {
      now,
      bytesRoutes: {
        [WORLDS_PDF_URL]: worldsPdf,
      },
    },
  );

  assert.equal(output.race_date, "2027-01-31");
  assert.equal(output.races.length, 1);
  const race = output.races[0];
  assert.equal(race.name, "UCI World Championships Oostende");
  assert.equal(race.url, WORLDS_RACE_PAGE_URL);
  assert.equal(race.url, "https://cyclocross24.com/race/world-championships/");
  assert.equal(race.discipline, "cyclocross");
  assert.equal(race.classification, "CM");
  assert.equal(race.stage_info, null);
  assert.equal(race.startlist_status, "matched");
  assert.deepEqual(race.matched_riders, [
    "Michael Boros",
    "Mathieu van der Poel",
  ]);
});

test("cyclocross unavailable: race page without a Start List PDF link yields unavailable", async (t) => {
  const now = new Date("2026-12-28T18:00:00Z");
  const calendarHtml = `<ul>${cxCalendarRow({
    date: "2027-02-06",
    className: "CDM",
    title: "UCI World Cup Zonhoven",
    slug: "zonhoven",
    country: "Belgium",
    countryCode: "BE",
    sourceId: "18829",
  })}</ul>`;

  const { output, outputFile } = await runWithWatchlist(
    t,
    "Thibau Nys\n",
    {
      [RACES_URL]: roadPageHtml("2027-02-15", "UAE Tour"),
      [CX_CALENDAR_URL]: calendarHtml,
      [cxRacePageUrl("18829")]: cxRacePage18829,
    },
    { now },
  );

  assert.equal(output.race_date, "2027-02-06");
  const race = output.races[0];
  assert.equal(race.discipline, "cyclocross");
  assert.equal(race.classification, "CDM");
  assert.equal(race.url, "https://cyclocross24.com/race/zonhoven/");
  assert.equal(race.stage_info, null);
  assert.equal(race.startlist_status, "unavailable");
  assert.deepEqual(race.matched_riders, []);
  assert.deepEqual(JSON.parse(outputFile), output);
});

test("cyclocross unavailable: missing source_id warns and skips race page fetch", async (t) => {
  const now = new Date("2026-12-28T18:00:00Z");
  const calendarHtml = `<ul>${cxCalendarRow({
    date: "2027-02-07",
    className: "CDM",
    title: "UCI World Cup Mystery",
    slug: "mystery",
    country: "Belgium",
    countryCode: "BE",
    sourceId: null,
  })}</ul>`;
  const warn = mock.method(console, "warn", () => {});
  t.after(() => warn.mock.restore());

  const { output } = await runWithWatchlist(
    t,
    "Thibau Nys\n",
    {
      [RACES_URL]: roadPageHtml("2027-02-15", "UAE Tour"),
      [CX_CALENDAR_URL]: calendarHtml,
      // No race page route: fetching it would throw "Unexpected fetch".
    },
    { now },
  );

  assert.equal(output.race_date, "2027-02-07");
  assert.equal(output.races[0].startlist_status, "unavailable");
  assert.deepEqual(output.races[0].matched_riders, []);
  assert.equal(warn.mock.callCount(), 1);
});

test("failure: CX startlist PDF fetch error propagates", async (t) => {
  const now = new Date("2026-12-28T18:00:00Z");
  const error = new Error(`GET ${BESANCON_PDF_URL} failed: 503 Service Unavailable`);

  await assert.rejects(
    runWithWatchlist(
      t,
      "Thibau Nys\n",
      {
        [RACES_URL]: roadPageHtml("2027-01-19"),
        [CX_CALENDAR_URL]: cxCalendarHtml,
        [cxRacePageUrl("18705")]: cxRacePage18705,
      },
      {
        now,
        bytesRoutes: { [BESANCON_PDF_URL]: error },
      },
    ),
    error,
  );
});

test("failure: malformed CX startlist PDF bytes propagate parse error", async (t) => {
  const now = new Date("2026-12-28T18:00:00Z");

  await assert.rejects(
    runWithWatchlist(
      t,
      "Thibau Nys\n",
      {
        [RACES_URL]: roadPageHtml("2027-01-19"),
        [CX_CALENDAR_URL]: cxCalendarHtml,
        [cxRacePageUrl("18705")]: cxRacePage18705,
      },
      {
        now,
        bytesRoutes: { [BESANCON_PDF_URL]: new Uint8Array([1, 2, 3]) },
      },
    ),
    /Invalid PDF/,
  );
});

test("failure: CX race page fetch error propagates", async (t) => {
  const now = new Date("2026-12-28T18:00:00Z");
  const pageUrl = cxRacePageUrl("18705");

  await assert.rejects(
    runWithWatchlist(
      t,
      "Thibau Nys\n",
      {
        [RACES_URL]: roadPageHtml("2027-01-19"),
        [CX_CALENDAR_URL]: cxCalendarHtml,
        [pageUrl]: new Error(`GET ${pageUrl} failed: 500 Internal Server Error`),
      },
      { now },
    ),
    new Error(`GET ${pageUrl} failed: 500 Internal Server Error`),
  );
});

test("failure: CX calendar fetch error propagates", async (t) => {
  const error = new Error(`GET ${CX_CALENDAR_URL} failed: 500 Internal Server Error`);

  await assert.rejects(
    runWithWatchlist(t, "Tadej Pogacar\n", {
      [RACES_URL]: roadPageHtml("2027-01-19"),
      [CX_CALENDAR_URL]: error,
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
      [CX_CALENDAR_URL]: cxCalendarHtml,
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
