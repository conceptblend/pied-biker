/// <reference types="node" />
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseStartlist } from "../src/domestique.js";

const startlistHtml = readFileSync(
  new URL("../../test/fixtures/startlist.html", import.meta.url),
  "utf8",
);
const emptyStartlistHtml = readFileSync(
  new URL("../../test/fixtures/empty-startlist.html", import.meta.url),
  "utf8",
);
const missingMarkerHtml = readFileSync(
  new URL("../../test/fixtures/missing-marker.html", import.meta.url),
  "utf8",
);

test("parseStartlist returns all riders in startlist order", () => {
  const riders = parseStartlist(startlistHtml);

  assert.equal(riders.length, 14);
  assert.equal(riders[0], "Tadej Pogacar");
  assert.ok(riders.includes("Tadej Pogacar"));
  assert.ok(riders.includes("Mathieu van der Poel"));
  assert.equal(riders[riders.length - 1], "Florian Sénéchal");
});

test("parseStartlist returns an empty array for an empty startList", () => {
  assert.deepEqual(parseStartlist(emptyStartlistHtml), []);
});

test("parseStartlist returns an empty array when edition_data marker is absent", () => {
  assert.deepEqual(parseStartlist(missingMarkerHtml), []);
});

test("parseStartlist returns an empty array when startList is missing", () => {
  assert.deepEqual(
    parseStartlist('<script>var edition_data = {"id":1,"title":"2027"};</script>'),
    [],
  );
});

test("parseStartlist throws on malformed JSON", () => {
  assert.throws(
    () =>
      parseStartlist('<script>var edition_data = {"startList":[};</script>'),
    /edition_data/,
  );
});
