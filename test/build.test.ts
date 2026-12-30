/// <reference types="node" />
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Race } from "../src/types.js";
import { buildOutput, buildOutputRace } from "../src/build.js";

function makeRace(overrides: Partial<Race> = {}): Race {
  return {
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
    ...overrides,
  };
}

test("stage_info is Stage N of M for multi-stage races with more than one stage", () => {
  const output = buildOutputRace(makeRace(), "matched", ["Tadej Pogacar"]);
  assert.equal(output.stage_info, "Stage 8 of 21");
});

test("stage_info is null for single-stage/one-day races and null stage types", () => {
  assert.equal(
    buildOutputRace(
      makeRace({ stage_type: "single-stage", stage_number: 1, total_stages: 1 }),
      "no_match",
      [],
    ).stage_info,
    null,
  );
  assert.equal(
    buildOutputRace(
      makeRace({ stage_type: "one-day", stage_number: 1, total_stages: 5 }),
      "no_match",
      [],
    ).stage_info,
    null,
  );
  assert.equal(
    buildOutputRace(
      makeRace({ stage_type: null, stage_number: null, total_stages: null }),
      "unavailable",
      [],
    ).stage_info,
    null,
  );
});

test("stage_info is null when a multi-stage race has total_stages of 1 or less", () => {
  assert.equal(
    buildOutputRace(
      makeRace({ stage_type: "multi-stage", stage_number: 1, total_stages: 1 }),
      "no_match",
      [],
    ).stage_info,
    null,
  );
  assert.equal(
    buildOutputRace(
      makeRace({ stage_type: "multi-stage", stage_number: 1, total_stages: 0 }),
      "no_match",
      [],
    ).stage_info,
    null,
  );
  assert.equal(
    buildOutputRace(
      makeRace({ stage_type: "multi-stage", stage_number: 1, total_stages: null }),
      "no_match",
      [],
    ).stage_info,
    null,
  );
});

test("buildOutputRace maps fields and appends startlist/ to the edition URL", () => {
  const race = makeRace();
  const output = buildOutputRace(race, "matched", ["Tadej Pogacar", "Rui Oliveira"]);

  assert.deepEqual(output, {
    name: "Vuelta a España",
    date: "2026-08-22",
    url: "https://www.domestiquecycling.com/en/cycling-races/vuelta-a-espana/2026/startlist/",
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
    matched_riders: ["Tadej Pogacar", "Rui Oliveira"],
  });
});

test("buildOutputRace passes null enrichment fields through unchanged", () => {
  const race = makeRace({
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
  });

  assert.deepEqual(buildOutputRace(race, "unavailable", []), {
    name: "GP Québec",
    date: "2026-09-11",
    url: "https://www.domestiquecycling.com/en/cycling-races/gp-quebec/2026/startlist/",
    country: "Canada",
    discipline: "road",
    classification: null,
    time_start: null,
    time_end: null,
    distance: null,
    location_start: null,
    location_end: null,
    stage_info: null,
    startlist_status: "unavailable",
    matched_riders: [],
  });
});

test("buildOutputRace keeps the official CX race URL for cyclocross races", () => {
  const race = makeRace({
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

  assert.deepEqual(buildOutputRace(race, "unavailable", []), {
    name: "UCI World Cup Besançon",
    date: "2026-12-29",
    url: "https://www.ucicyclocrossworldcup.com/en/calendar/2026-2027/besancon-2",
    country: "France",
    discipline: "cyclocross",
    classification: "CDM",
    time_start: null,
    time_end: null,
    distance: null,
    location_start: null,
    location_end: null,
    stage_info: null,
    startlist_status: "unavailable",
    matched_riders: [],
  });
});

test("buildOutputRace preserves the CM classification for cyclocross championships and ignores startlist candidates", () => {
  const race = makeRace({
    date: "2027-01-31",
    title: "2027 UCI Cyclo-cross World Championships",
    edition_url: "https://www.uci.org/competition-details/2027/CRO/74371",
    country: "Belgium",
    stage_type: null,
    stage_number: null,
    total_stages: null,
    state: "upcoming",
    discipline: "cyclocross",
    classification: "CM",
    source_id: null,
    startlist_pdf_urls: [
      "https://chronorace.blob.core.windows.net/webresources/20270129_cro/ost_cro_me_31_startlist.pdf",
    ],
  });

  const output = buildOutputRace(race, "no_match", []);
  assert.equal(
    output.url,
    "https://www.uci.org/competition-details/2027/CRO/74371",
  );
  assert.equal(output.discipline, "cyclocross");
  assert.equal(output.classification, "CM");
  assert.equal(output.stage_info, null);
  assert.ok(!("startlist_pdf_urls" in output));
});

test("buildOutput wraps races in the published output shape", () => {
  const race = buildOutputRace(makeRace(), "no_match", []);
  const output = buildOutput("2026-08-28T18:00:00Z", "2026-08-22", [race]);

  assert.deepEqual(output, {
    generated_at: "2026-08-28T18:00:00Z",
    race_date: "2026-08-22",
    races: [race],
  });
});

test("buildOutput supports an empty result with a null race_date", () => {
  assert.deepEqual(buildOutput("2026-12-31T18:00:00Z", null, []), {
    generated_at: "2026-12-31T18:00:00Z",
    race_date: null,
    races: [],
  });
});
