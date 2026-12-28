/// <reference types="node" />
import { test } from "node:test";
import assert from "node:assert/strict";
import { matchRiders, normalizeRiderName } from "../src/names.js";

test("normalizeRiderName handles LAST First vs First Last and particles", () => {
  assert.equal(
    normalizeRiderName("VAN DER POEL Mathieu"),
    normalizeRiderName("Mathieu van der Poel"),
  );
  assert.equal(normalizeRiderName("VAN DER POEL Mathieu"), "der mathieu poel van");

  assert.equal(
    normalizeRiderName("VAN AERT Wout"),
    normalizeRiderName("Wout van Aert"),
  );
  assert.equal(
    normalizeRiderName("DEL GROSSO Tibor"),
    normalizeRiderName("Tibor Del Grosso"),
  );
});

test("normalizeRiderName is case- and diacritic-insensitive", () => {
  assert.equal(normalizeRiderName("POGAČAR Tadej"), "pogacar tadej");
  assert.equal(normalizeRiderName("Tadej Pogacar"), "pogacar tadej");
  assert.equal(
    normalizeRiderName("POGAČAR Tadej"),
    normalizeRiderName("Tadej Pogacar"),
  );

  assert.equal(
    normalizeRiderName("Bäckstedt Zoe"),
    normalizeRiderName("ZOE BACKSTEDT"),
  );
  assert.equal(
    normalizeRiderName("Boroš Viktor"),
    normalizeRiderName("Viktor Boros"),
  );
  assert.equal(normalizeRiderName("Rémi Cavagna"), "cavagna remi");
  assert.equal(normalizeRiderName("Søren Wærenskjold"), "soren waerenskjold");
  assert.equal(normalizeRiderName("Łukasz Wiśniowski"), "lukasz wisniowski");
});

test("normalizeRiderName treats punctuation, hyphens, and apostrophes as spaces", () => {
  assert.equal(normalizeRiderName("O'Connor Ben"), normalizeRiderName("Ben O Connor"));
  assert.equal(normalizeRiderName("Jean-Pierre Dupont"), normalizeRiderName("Dupont Jean Pierre"));
  assert.equal(normalizeRiderName("O'Connor Ben"), "ben connor o");
  assert.equal(normalizeRiderName("Anne-Marie  de la-Croix"), "anne croix de la marie");
});

test("normalizeRiderName strips leading bib numbers and trailing country", () => {
  assert.equal(
    normalizeRiderName("2 Tibor Del Grosso (Netherlands)"),
    normalizeRiderName("Tibor Del Grosso"),
  );
  assert.equal(
    normalizeRiderName("20. Wout van Aert (Belgium)"),
    normalizeRiderName("Wout van Aert"),
  );
  assert.equal(normalizeRiderName("POGAČAR Tadej (SLO)"), "pogacar tadej");
  assert.equal(normalizeRiderName("2 Tibor Del Grosso (Netherlands)"), "del grosso tibor");
});

test("normalizeRiderName decodes basic HTML entities and sorts tokens", () => {
  assert.equal(normalizeRiderName("O&#039;Connor &amp; Co"), normalizeRiderName("Co O Connor"));
  assert.equal(normalizeRiderName("  "), "");
});

test("matchRiders matches normalized names and returns watchlist order and spelling", () => {
  const watchlist = [
    "Mathieu van der Poel",
    "Tadej Pogacar",
    "Not A Rider",
    "Wout van Aert",
  ];
  const startlist = [
    "VAN AERT Wout",
    "POGAČAR Tadej",
    "VAN DER POEL Mathieu",
    "Jonas Vingegaard",
  ];

  assert.deepEqual(matchRiders(watchlist, startlist), [
    "Mathieu van der Poel",
    "Tadej Pogacar",
    "Wout van Aert",
  ]);
});

test("matchRiders keeps watchlist order regardless of startlist order", () => {
  const watchlist = ["Wout van Aert", "Mathieu van der Poel"];
  const startlist = ["VAN DER POEL Mathieu", "VAN AERT Wout"];

  assert.deepEqual(matchRiders(watchlist, startlist), [
    "Wout van Aert",
    "Mathieu van der Poel",
  ]);
});

test("matchRiders keeps original watchlist spelling and handles bib/country prefixes", () => {
  assert.deepEqual(
    matchRiders(
      ["tadej pogacar", "Tibor Del Grosso", "Wout van Aert"],
      ["POGAČAR Tadej", "2 Tibor Del Grosso (Netherlands)", "20. Wout van Aert (Belgium)"],
    ),
    ["tadej pogacar", "Tibor Del Grosso", "Wout van Aert"],
  );
});

test("matchRiders returns an empty array when nobody matches or lists are empty", () => {
  assert.deepEqual(matchRiders(["Tadej Pogacar"], ["Jonas Vingegaard"]), []);
  assert.deepEqual(matchRiders([], ["Tadej Pogacar"]), []);
  assert.deepEqual(matchRiders(["Tadej Pogacar"], []), []);
  assert.deepEqual(matchRiders([""], ["", "  "]), []);
  assert.deepEqual(matchRiders(["2"], ["2"]), []);
});
