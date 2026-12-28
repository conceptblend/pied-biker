/// <reference types="node" />
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Race } from "../src/types.js";
import { selectNextDate } from "../src/select.js";

function makeRace(overrides: Partial<Race>): Race {
  return {
    date: "",
    title: "",
    edition_url: "",
    country: "",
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
    ...overrides,
  };
}

// Regression fixtures ported verbatim from test.sh.
const ongoingMultistageRace = makeRace({
  date: "2026-08-22",
  title: "Vuelta a España",
  stage_type: "multi-stage",
  state: "ongoing",
});
const ongoingOnedayRace = makeRace({
  date: "2026-08-28",
  title: "Some Ongoing One-Day Race",
  stage_type: "one-day",
  state: "ongoing",
});
const upcomingTodayRace = makeRace({
  date: "2026-08-28",
  title: "Some Race Later Today",
  stage_type: "one-day",
  state: "upcoming",
});
const futureRace = makeRace({
  date: "2026-08-30",
  title: "Bretagne Classic",
  stage_type: "one-day",
  state: "upcoming",
});

test("ongoing multi-stage race is selected over a later one-day race", () => {
  assert.equal(
    selectNextDate([ongoingMultistageRace, futureRace], "2026-08-28"),
    "2026-08-22",
  );
});

test("with no ongoing race, nearest future date is selected", () => {
  assert.equal(selectNextDate([futureRace], "2026-08-28"), "2026-08-30");
});

test("an ongoing one-day race does not override the future race (only multi-stage does)", () => {
  assert.equal(
    selectNextDate([ongoingOnedayRace, futureRace], "2026-08-28"),
    "2026-08-30",
  );
});

test("a race merely upcoming today is skipped in favor of a later date", () => {
  assert.equal(
    selectNextDate([upcomingTodayRace, futureRace], "2026-08-28"),
    "2026-08-30",
  );
});

test("returns undefined when there are no future races", () => {
  assert.equal(selectNextDate([upcomingTodayRace], "2026-08-28"), undefined);
  assert.equal(selectNextDate([], "2026-08-28"), undefined);
});

test("earliest ongoing multi-stage date wins when multiple are ongoing", () => {
  const laterOngoing = makeRace({
    date: "2026-08-29",
    title: "Later Grand Tour",
    stage_type: "multi-stage",
    state: "ongoing",
  });
  assert.equal(
    selectNextDate([laterOngoing, ongoingMultistageRace, futureRace], "2026-08-28"),
    "2026-08-22",
  );
});
