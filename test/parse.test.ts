/// <reference types="node" />
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Race } from "../src/types.js";
import { extractEmbeddedJson, parseRacesPage } from "../src/domestique.js";

const racesHtml = readFileSync(
  new URL("../../test/fixtures/races-page.html", import.meta.url),
  "utf8",
);

test("parseRacesPage filters to UWT upcoming/ongoing races and sorts by date", () => {
  const races = parseRacesPage(racesHtml);

  assert.equal(races.length, 9);
  assert.deepEqual(
    races.map((race) => race.date),
    [
      "2026-08-22",
      "2026-08-30",
      "2026-09-11",
      "2027-01-19",
      "2027-01-31",
      "2027-02-15",
      "2027-03-20",
      "2027-04-04",
      "2027-08-22",
    ],
  );
  assert.deepEqual(
    races.map((race) => race.title),
    [
      "Vuelta a España",
      "Bretagne Classic",
      "GP Québec",
      "Tour Down Under",
      "Cadel Evans Great Ocean",
      "UAE Tour",
      "Milano-Sanremo",
      "Ronde van Vlaanderen",
      "Bretagne Classic",
    ],
  );

  // Non-UWT categories (1.WWT, 2.WWT, 1.Pro, 2.Pro) are excluded.
  const urls = races.map((race) => race.edition_url);
  assert.ok(!urls.some((url) => url.includes("tour-down-under-women")));
  assert.ok(!urls.some((url) => url.includes("classic-lorient-agglomeration")));
  assert.ok(!urls.some((url) => url.includes("gp-de-fourmies")));
  assert.ok(!urls.some((url) => url.includes("tour-of-britain")));
  // Finished races are excluded (the 2026 Ronde van Vlaanderen).
  assert.ok(!urls.some((url) => url.includes("ronde-van-vlaanderen/2026/")));
  // Older years sort after 2026 entries.
  assert.equal(
    races[3].edition_url,
    "https://www.domestiquecycling.com/en/cycling-races/tour-down-under/2027/",
  );
});

test("parseRacesPage enriches the ongoing Vuelta from matchcenter", () => {
  const races = parseRacesPage(racesHtml);
  const vuelta = races.find(
    (race) => race.title === "Vuelta a España" && race.date === "2026-08-22",
  );

  assert.ok(vuelta);
  assert.deepEqual(vuelta, {
    date: "2026-08-22",
    title: "Vuelta a España",
    edition_url:
      "https://www.domestiquecycling.com/en/cycling-races/vuelta-a-espana/2026/",
    country: "Spain",
    time_start: "12:42",
    time_end: "16:30",
    distance: 171,
    location_start: "Pucol",
    location_end: "Xeraco",
    stage_type: "multi-stage",
    stage_number: 8,
    total_stages: 21,
    state: "ongoing",
    discipline: "road",
    classification: null,
    source_id: null,
  } satisfies Race);
});

test("parseRacesPage enriches single-stage races and handles empty location", () => {
  const races = parseRacesPage(racesHtml);
  const bretagne = races.find(
    (race) => race.date === "2026-08-30" && race.title === "Bretagne Classic",
  );

  assert.ok(bretagne);
  assert.deepEqual(bretagne, {
    date: "2026-08-30",
    title: "Bretagne Classic",
    edition_url:
      "https://www.domestiquecycling.com/en/cycling-races/bretagne-classic/2026/",
    country: "France",
    time_start: "10:45",
    time_end: "15:59",
    distance: 228.3,
    location_start: null,
    location_end: null,
    stage_type: "single-stage",
    stage_number: 1,
    total_stages: 1,
    state: "upcoming",
    discipline: "road",
    classification: null,
    source_id: null,
  } satisfies Race);
});

test("parseRacesPage leaves enrichment null for races absent from matchcenter", () => {
  const races = parseRacesPage(racesHtml);
  const quebec = races.find((race) => race.title === "GP Québec");

  assert.ok(quebec);
  assert.deepEqual(quebec, {
    date: "2026-09-11",
    title: "GP Québec",
    edition_url:
      "https://www.domestiquecycling.com/en/cycling-races/gp-quebec/2026/",
    country: "Canada",
    time_start: null,
    time_end: null,
    distance: null,
    location_start: null,
    location_end: null,
    stage_type: null,
    stage_number: null,
    total_stages: null,
    state: "upcoming",
    discipline: "road",
    classification: null,
    source_id: null,
  } satisfies Race);
});

test("parseRacesPage works when matchcenter is absent", () => {
  const html = `<script>
    var race_calendar = {"1":{"title":"Test Race","url":"https://example.com/test/2027/","dateStart":"2027-01-01","state":"upcoming","category":"1.UWT","country":{"full":"Testland"}}};
  </script>`;

  const races = parseRacesPage(html);
  assert.equal(races.length, 1);
  assert.deepEqual(races[0], {
    date: "2027-01-01",
    title: "Test Race",
    edition_url: "https://example.com/test/2027/",
    country: "Testland",
    time_start: null,
    time_end: null,
    distance: null,
    location_start: null,
    location_end: null,
    stage_type: null,
    stage_number: null,
    total_stages: null,
    state: "upcoming",
    discipline: "road",
    classification: null,
    source_id: null,
  } satisfies Race);
});

test("parseRacesPage throws when race_calendar is missing", () => {
  assert.throws(
    () => parseRacesPage("<script>var matchcenter = {};</script>"),
    /race_calendar/,
  );
});

test("extractEmbeddedJson extracts balanced objects with trailing semicolons", () => {
  const html = `<script>var data = {"a":1,"nested":{"b":"x}; still string"},"arr":[1,2]};</script>`;
  assert.deepEqual(extractEmbeddedJson(html, "data"), {
    a: 1,
    nested: { b: "x}; still string" },
    arr: [1, 2],
  });
});

test("extractEmbeddedJson throws on missing marker", () => {
  assert.throws(
    () => extractEmbeddedJson("<script>var other = {};</script>", "data"),
    /not found/,
  );
});

test("extractEmbeddedJson throws on unsupported or invalid JSON", () => {
  assert.throws(
    () => extractEmbeddedJson("<script>var data = {a: 1};</script>", "data"),
    /Invalid JSON/,
  );
  assert.throws(
    () => extractEmbeddedJson("<script>var data = [1, 2];</script>", "data"),
    /not a JSON object literal/,
  );
  assert.throws(
    () =>
      extractEmbeddedJson(
        '<script>var data = {"a": 1,};</script>',
        "data",
      ),
    /Invalid JSON/,
  );
});
