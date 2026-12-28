/// <reference types="node" />
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildOutputRace } from "../src/build.js";
import { parseCxCalendarPage } from "../src/cyclocross.js";

const calendarHtml = readFileSync(
  new URL("../../test/fixtures/cx-calendar.html", import.meta.url),
  "utf8",
);

test("parseCxCalendarPage parses upcoming CDM/CM rows from the fixture and sorts by date", () => {
  const races = parseCxCalendarPage(calendarHtml, "2026-12-28");

  assert.equal(races.length, 3);
  assert.deepEqual(
    races.map((race) => race.date),
    ["2026-12-29", "2027-01-03", "2027-01-31"],
  );
  assert.deepEqual(
    races.map((race) => race.title),
    [
      "UCI World Cup Besançon",
      "UCI World Cup Zonhoven",
      "UCI World Championships Oostende",
    ],
  );
  assert.deepEqual(
    races.map((race) => race.classification),
    ["CDM", "CDM", "CM"],
  );
  assert.deepEqual(
    races.map((race) => race.source_id),
    ["18705", "18731", "18829"],
  );
  assert.deepEqual(
    races.map((race) => race.country),
    ["France", "Belgium", "Belgium"],
  );
  assert.deepEqual(
    races.map((race) => race.edition_url),
    [
      "https://cyclocross24.com/race/besancon/",
      "https://cyclocross24.com/race/zonhoven/",
      "https://cyclocross24.com/race/world-championships/",
    ],
  );

  assert.deepEqual(races[0], {
    date: "2026-12-29",
    title: "UCI World Cup Besançon",
    edition_url: "https://cyclocross24.com/race/besancon/",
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
    source_id: "18705",
  });
});

test("parseCxCalendarPage excludes non-CDM/CM, cancelled, and past rows", () => {
  const races = parseCxCalendarPage(calendarHtml, "2026-12-28");
  const titles = races.map((race) => race.title);

  // C1/C2/CN/CC rows (future and past) are excluded.
  assert.ok(!titles.includes("Superprestige Diegem"));
  assert.ok(!titles.includes("Grand Prix du Nouvel An Pétange"));
  assert.ok(!titles.includes("Belgian National Championships Bilzen"));
  // Past CDM and CC rows are excluded.
  assert.ok(!titles.includes("UCI World Cup Namur"));
  assert.ok(!titles.includes("UEC European Championships Zeddam"));
});

test("parseCxCalendarPage uses strict date > today filtering", () => {
  const onRaceDay = parseCxCalendarPage(calendarHtml, "2026-12-29");
  assert.deepEqual(
    onRaceDay.map((race) => race.date),
    ["2027-01-03", "2027-01-31"],
  );

  const afterAll = parseCxCalendarPage(calendarHtml, "2027-01-31");
  assert.deepEqual(afterAll, []);
});

test("parseCxCalendarPage handles double quotes, multiline attributes, entities, and slug URLs", () => {
  const html = `
    <ul>
      <li
        class="cx-cal-row"
        data-race-class="CDM"
        data-race-country="BE"
      >
        <time datetime="2027-02-02">Tue 02 Feb</time>
        <img class="flag bs16" alt="Belgium" src="/images/flag/Belgium.png">
        <a href="https://cyclocross24.com/race/test-cup/">
          <div class="cx-cal-truncate">UCI World Cup &quot;Test&quot; &amp; Caf&#233;</div>
        </a>
        <div class="cx-cal-class">CDM</div>
        <div class="cx-cal-winner" data-race="20001"></div>
      </li>
      <li class="cx-cal-row" data-race-class="CDM" data-race-country="BE">
        <time datetime="2027-02-03">Wed 03 Feb</time>
        <img class="flag bs16" alt="Belgium" src="/images/flag/Belgium.png">
        <a href="race/no-scheme/"><div class="cx-cal-truncate">No Scheme Cross</div></a>
        <div class="cx-cal-winner"></div>
      </li>
    </ul>
  `;

  const races = parseCxCalendarPage(html, "2026-12-28");
  assert.equal(races.length, 2);
  assert.equal(races[0].title, 'UCI World Cup "Test" & Café');
  assert.equal(races[0].edition_url, "https://cyclocross24.com/race/test-cup/");
  assert.equal(races[0].source_id, "20001");
  assert.equal(races[1].edition_url, "https://cyclocross24.com/race/no-scheme/");
  assert.equal(races[1].source_id, null);
});

test("parseCxCalendarPage excludes cancelled CDM/CM rows", () => {
  const makeRow = (title: string, extraClass = "", extra = ""): string => `
    <li class='cx-cal-row' data-race-class='CDM' data-race-country='FR'>
      <time datetime='2027-02-04'>Thu 04 Feb</time>
      <img class='flag bs16' alt='France' src='/images/flag/France.png'>
      <a href='/race/cancelled-test/'><div class='cx-cal-truncate'>${title}</div></a>
      <div class='cx-cal-race ${extraClass}'></div>
      <div class='cx-cal-winner' data-race='1'>${extra}</div>
    </li>
  `;

  const html = `<ul>
    ${makeRow("Linethrough Cross", "linethrough")}
    ${makeRow("Cancel Div Cross", "", "<div class='cx-cal-cancel'>Cancelled</div>")}
    ${makeRow("Text Cancelled Cross", "", "<span>Cancelled</span>")}
    <li class='cx-cal-row' data-race-class='CM' data-race-country='BE'>
      <time datetime='2027-02-05'>Fri 05 Feb</time>
      <img class='flag bs16' alt='Belgium' src='/images/flag/Belgium.png'>
      <a href='/race/valid-championships/'><div class='cx-cal-truncate'>Valid Championships</div></a>
      <div class='cx-cal-winner' data-race='2'></div>
    </li>
  </ul>`;

  const races = parseCxCalendarPage(html, "2026-12-28");
  assert.deepEqual(
    races.map((race) => race.title),
    ["Valid Championships"],
  );
  assert.equal(races[0].classification, "CM");
});

test("parseCxCalendarPage falls back to data-race-country when flag alt is missing", () => {
  const html = `
    <li class='cx-cal-row' data-race-class='CDM' data-race-country='CZ'>
      <time datetime='2027-03-01'>Mon 01 Mar</time>
      <img class='flag bs16' alt='' src='/images/flag/Czech.png'>
      <a href='/race/czech-cup/'><div class='cx-cal-truncate'>UCI World Cup Czechia</div></a>
      <div class='cx-cal-winner' data-race='3'></div>
    </li>
    <li class='cx-cal-row' data-race-class='CDM' data-race-country='US'>
      <time datetime='2027-03-02'>Tue 02 Mar</time>
      <a href='/race/us-cup/'><div class='cx-cal-truncate'>UCI World Cup USA</div></a>
      <div class='cx-cal-winner' data-race='4'></div>
    </li>
  `;

  const races = parseCxCalendarPage(html, "2026-12-28");
  assert.deepEqual(
    races.map((race) => race.country),
    ["Czech Republic", "United States"],
  );
});

test("parseCxCalendarPage ignores header rows and returns empty array when no races match", () => {
  const headerOnly = `
    <li class='cx-cal-row cx-cal-head titlebar d-none d-lg-grid' aria-hidden='true'>
      <div>Date</div><div>Race</div>
    </li>
  `;
  assert.deepEqual(parseCxCalendarPage(headerOnly, "2026-12-28"), []);
  assert.deepEqual(parseCxCalendarPage("", "2026-12-28"), []);
});

test("buildOutputRace keeps the cyclocross24 race URL without appending startlist/", () => {
  const races = parseCxCalendarPage(calendarHtml, "2026-12-28");
  const output = buildOutputRace(races[0], "unavailable", []);

  assert.equal(output.url, "https://cyclocross24.com/race/besancon/");
  assert.ok(!output.url.endsWith("startlist/"));
  assert.equal(output.discipline, "cyclocross");
  assert.equal(output.classification, "CDM");
  assert.equal(output.stage_info, null);
});
