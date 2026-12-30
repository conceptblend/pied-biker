/// <reference types="node" />
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildOutputRace } from "../src/build.js";
import {
  findUciWorldsHubUrl,
  generateWorldsStartlistPdfUrls,
  parseUciScheduleDate,
  parseUciWorldsDetailPage,
  parseUciWorldsHubPage,
  parseWorldCupCalendarPage,
  uciWorldsTargetYear,
} from "../src/cyclocross.js";

const fixture = (name: string): string =>
  readFileSync(new URL(`../../test/fixtures/${name}`, import.meta.url), "utf8");

const calendarHtml = fixture("cx-world-cup-calendar.html");
const disciplineHtml = fixture("uci-cx-discipline.html");
const hubHtml = fixture("uci-worlds-hub.html");
const detailHtml = fixture("uci-worlds-detail.html");

test("parseWorldCupCalendarPage parses upcoming CDM cards from the fixture and sorts by date", () => {
  const races = parseWorldCupCalendarPage(calendarHtml, "2026-12-28");

  assert.deepEqual(
    races.map((race) => race.date),
    [
      "2026-12-29",
      "2027-01-03",
      "2027-01-17",
      "2027-01-23",
      "2027-01-24",
    ],
  );
  assert.deepEqual(
    races.map((race) => race.title),
    [
      "UCI World Cup Besançon",
      "UCI World Cup Zonhoven",
      "UCI World Cup Benidorm",
      "UCI World Cup Hamme",
      "UCI World Cup Hoogerheide",
    ],
  );
  assert.deepEqual(
    races.map((race) => race.country),
    ["France", "Belgium", "Spain", "Belgium", "Netherlands"],
  );
  assert.deepEqual(
    races.map((race) => race.edition_url),
    [
      "https://www.ucicyclocrossworldcup.com/en/calendar/2026-2027/besancon-2",
      "https://www.ucicyclocrossworldcup.com/en/calendar/2026-2027/zonhoven-4",
      "https://www.ucicyclocrossworldcup.com/en/calendar/2026-2027/benidorm-4",
      "https://www.ucicyclocrossworldcup.com/en/calendar/2026-2027/hamme",
      "https://www.ucicyclocrossworldcup.com/en/calendar/2026-2027/hoogerheide-6",
    ],
  );
  assert.ok(races.every((race) => race.classification === "CDM"));
  assert.ok(races.every((race) => race.source_id === null));

  assert.deepEqual(races[0], {
    date: "2026-12-29",
    title: "UCI World Cup Besançon",
    edition_url:
      "https://www.ucicyclocrossworldcup.com/en/calendar/2026-2027/besancon-2",
    country: "France",
    time_start: null,
    time_end: null,
    distance: null,
    location_start: null,
    location_end: null,
    stage_type: null,
    stage_number: null,
    total_stages: null,
    state: "upcoming",
    discipline: "cyclocross",
    classification: "CDM",
    source_id: null,
  });
});

test("parseWorldCupCalendarPage excludes past rounds and uses strict date > today filtering", () => {
  const races = parseWorldCupCalendarPage(calendarHtml, "2026-12-30");
  assert.deepEqual(
    races.map((race) => race.date),
    ["2027-01-03", "2027-01-17", "2027-01-23", "2027-01-24"],
  );
  assert.ok(!races.some((race) => race.title === "UCI World Cup Namur"));
  assert.ok(!races.some((race) => race.title === "UCI World Cup Besançon"));

  const onRaceDay = parseWorldCupCalendarPage(calendarHtml, "2027-01-03");
  assert.deepEqual(
    onRaceDay.map((race) => race.date),
    ["2027-01-17", "2027-01-23", "2027-01-24"],
  );

  assert.deepEqual(parseWorldCupCalendarPage(calendarHtml, "2027-01-24"), []);
});

test("parseWorldCupCalendarPage dedupes by race URL and decodes entities/query strings", () => {
  const card = (date: string, location: string): string => `
    <div class="competition-block">
      <div class="competition-block-left">
        <p class="competition-block-date">${date}</p>
        <div class="competition-block-location">
          <img class="flag" src="/flag.jpg" alt="France">
          <p>${location}</p>
        </div>
      </div>
      <div class="competition-block-right">
        <a class="dark-link" href="/en/calendar/2026-2027/besancon-2?utm=1&amp;x=2">More info</a>
      </div>
    </div>`;
  const html = `${card("02/02/27", "Besan&ccedil;on")}${card("03/02/27", "Ignored Duplicate")}`;

  const races = parseWorldCupCalendarPage(html, "2026-12-28");
  assert.equal(races.length, 1);
  assert.equal(races[0].date, "2027-02-02");
  assert.equal(races[0].title, "UCI World Cup Besançon");
  assert.equal(
    races[0].edition_url,
    "https://www.ucicyclocrossworldcup.com/en/calendar/2026-2027/besancon-2",
  );
  assert.equal(races[0].country, "France");
});

test("parseWorldCupCalendarPage ignores malformed cards and returns empty when none match", () => {
  assert.deepEqual(parseWorldCupCalendarPage("", "2026-12-28"), []);
  assert.deepEqual(
    parseWorldCupCalendarPage(
      `<div class="competition-block"><p class="competition-block-date">bad/date</p></div>`,
      "2026-12-28",
    ),
    [],
  );
});

test("uciWorldsTargetYear picks the upcoming championships year", () => {
  assert.equal(uciWorldsTargetYear("2026-12-30"), 2027);
  assert.equal(uciWorldsTargetYear("2027-01-15"), 2027);
  assert.equal(uciWorldsTargetYear("2027-02-28"), 2027);
  assert.equal(uciWorldsTargetYear("2027-03-01"), 2028);
  assert.equal(uciWorldsTargetYear("2026-01-05"), 2026);
  assert.throws(() => uciWorldsTargetYear("not-a-date"), /Invalid date/);
});

test("findUciWorldsHubUrl selects the target year and ignores other hubs/masters", () => {
  assert.equal(
    findUciWorldsHubUrl(disciplineHtml, 2027),
    "https://www.uci.org/competition-hub/2027-uci-cyclo-cross-world-championships/5VLL2BRMbgM6HA3KRXUSyL",
  );
  assert.equal(
    findUciWorldsHubUrl(disciplineHtml, 2026),
    "https://www.uci.org/competition-hub/2026-uci-cyclo-cross-world-championships/2iE1mPmxz9lnDXjHayoAwn",
  );
  assert.equal(findUciWorldsHubUrl(disciplineHtml, 2025), null);
  assert.equal(findUciWorldsHubUrl(disciplineHtml, 2028), null);
  assert.equal(findUciWorldsHubUrl("", 2027), null);
});

test("parseUciWorldsHubPage extracts the details link and host city", () => {
  assert.deepEqual(parseUciWorldsHubPage(hubHtml), {
    detailsUrl: "https://www.uci.org/competition-details/2027/CRO/74371",
    city: "Ostend",
  });

  const withoutDescription = `<script>var x = "/competition-details/2027/CRO/74371";</script>`;
  assert.deepEqual(parseUciWorldsHubPage(withoutDescription), {
    detailsUrl: "https://www.uci.org/competition-details/2027/CRO/74371",
    city: null,
  });

  assert.throws(
    () => parseUciWorldsHubPage("<html><head></head></html>"),
    /competition-details link not found/,
  );
});

test("parseUciWorldsDetailPage extracts the CM Race and startlist candidates", () => {
  const detailsUrl = "https://www.uci.org/competition-details/2027/CRO/74371";
  const race = parseUciWorldsDetailPage(detailHtml, {
    detailsUrl,
    city: "Ostend",
  });

  const candidates = race.startlist_pdf_urls ?? [];
  assert.equal(
    candidates[0],
    "https://chronorace.blob.core.windows.net/webresources/20270129_cro/ost_cro_me_31_startlist.pdf",
  );
  assert.ok(
    candidates.includes(
      "https://chronorace.blob.core.windows.net/webresources/20270129_cro/wel_cro_me_31_startlist.pdf",
    ),
  );
  assert.ok(
    candidates.includes(
      "https://chronorace.blob.core.windows.net/webresources/20270129_cro/oos_cro_me_31_startlist.pdf",
    ),
  );
  assert.ok(
    candidates.includes(
      "https://chronorace.blob.core.windows.net/webresources/20270129_cro/ost_cro_entries.pdf",
    ),
  );
  assert.equal(new Set(candidates).size, candidates.length);

  const { startlist_pdf_urls, ...rest } = race;
  assert.deepEqual(rest, {
    date: "2027-01-31",
    title: "2027 UCI Cyclo-cross World Championships",
    edition_url: detailsUrl,
    country: "Belgium",
    time_start: null,
    time_end: null,
    distance: null,
    location_start: null,
    location_end: null,
    stage_type: null,
    stage_number: null,
    total_stages: null,
    state: "upcoming",
    discipline: "cyclocross",
    classification: "CM",
    source_id: null,
  });
});

test("generateWorldsStartlistPdfUrls generates verified 2026 Hulst and expected 2027 Ostend candidates", () => {
  const hulst = generateWorldsStartlistPdfUrls({
    eventStartDate: "2026-01-30",
    city: "Hulst",
    venue: "Hulst",
  });
  assert.ok(
    hulst.includes(
      "https://chronorace.blob.core.windows.net/webresources/20260130_cro/hul_cro_me_31_startlist.pdf",
    ),
  );
  assert.ok(
    hulst.includes(
      "https://chronorace.blob.core.windows.net/webresources/20260130_cro/hul_cro_entries.pdf",
    ),
  );
  // City and venue are the same place, so each filename is generated once.
  assert.equal(hulst.length, 3);

  const ostend = generateWorldsStartlistPdfUrls({
    eventStartDate: "2027-01-29",
    city: "Ostend",
    venue: "Wellington Racecourse",
  });
  for (const code of ["ost", "wel", "oos"]) {
    for (const filename of [
      "me_31_startlist.pdf",
      "me_startlist.pdf",
      "entries.pdf",
    ]) {
      assert.ok(
        ostend.includes(
          `https://chronorace.blob.core.windows.net/webresources/20270129_cro/${code}_cro_${filename}`,
        ),
      );
    }
  }
  assert.equal(ostend.length, 9);
  assert.equal(new Set(ostend).size, ostend.length);
  assert.throws(
    () => generateWorldsStartlistPdfUrls({ eventStartDate: "2027-1-29" }),
    /Invalid World Championships start date/,
  );
});

test("parseUciScheduleDate parses English schedule dates robustly", () => {
  assert.equal(parseUciScheduleDate("31 Jan 2027"), "2027-01-31");
  assert.equal(parseUciScheduleDate(" 1  September  2027 "), "2027-09-01");
  assert.equal(parseUciScheduleDate("29 Jan 2027"), "2027-01-29");
  assert.throws(() => parseUciScheduleDate("31 Foo 2027"), /Invalid UCI schedule date/);
  assert.throws(() => parseUciScheduleDate("31 Feb 2027"), /Invalid UCI schedule date/);
  assert.throws(() => parseUciScheduleDate("2027-01-31"), /Invalid UCI schedule date/);
});

test("parseUciWorldsDetailPage throws on missing/malformed detail data", () => {
  const options = {
    detailsUrl: "https://www.uci.org/competition-details/2027/CRO/74371",
    city: "Ostend",
  };
  assert.throws(
    () => parseUciWorldsDetailPage("<div>no module</div>", options),
    /CompetitionDetailsModule/,
  );
  assert.throws(
    () =>
      parseUciWorldsDetailPage(
        '<div data-component="CompetitionDetailsModule" data-props="{&quot;bad&quot;"></div>',
        options,
      ),
    /invalid CompetitionDetailsModule JSON/,
  );

  const encodeProps = (value: unknown): string =>
    JSON.stringify(value)
      .replace(/&/g, "&amp;")
      .replace(/"/g, "&quot;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  const makeHtml = (props: unknown): string =>
    `<div data-component="CompetitionDetailsModule" data-props="${encodeProps(props)}"></div>`;

  assert.throws(
    () =>
      parseUciWorldsDetailPage(
        makeHtml({
          competitionDetails: { name: "2027 Worlds", country: "Belgium" },
          schedule: { items: [] },
        }),
        options,
      ),
    /schedule is empty/,
  );
  assert.throws(
    () =>
      parseUciWorldsDetailPage(
        makeHtml({
          competitionDetails: { name: "2027 Worlds", country: "Belgium" },
          schedule: {
            items: [
              {
                date: "29 Jan 2027",
                races: [{ raceName: "Women Elite", category: "Women Elite" }],
              },
            ],
          },
        }),
        options,
      ),
    /Men Elite race not found/,
  );
});

test("buildOutputRace keeps the official CX race URL without appending startlist/", () => {
  const races = parseWorldCupCalendarPage(calendarHtml, "2026-12-28");
  const output = buildOutputRace(races[0], "unavailable", []);

  assert.equal(
    output.url,
    "https://www.ucicyclocrossworldcup.com/en/calendar/2026-2027/besancon-2",
  );
  assert.ok(!output.url.endsWith("startlist/"));
  assert.equal(output.discipline, "cyclocross");
  assert.equal(output.classification, "CDM");
  assert.equal(output.stage_info, null);
});
