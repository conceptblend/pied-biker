/// <reference types="node" />
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  extractStartlistPdfUrl,
  parseCxParticipantsPdf,
} from "../src/cx-startlist.js";

const besanconPdf = readFileSync(
  new URL("../../test/fixtures/cx-world-cup-besancon-2026.pdf", import.meta.url),
);
const worldsPdf = readFileSync(
  new URL("../../test/fixtures/cx-worlds-hulst-2026.pdf", import.meta.url),
);
const racePage18705 = readFileSync(
  new URL("../../test/fixtures/cx-race-page-18705.html", import.meta.url),
  "utf8",
);
const racePage18829 = readFileSync(
  new URL("../../test/fixtures/cx-race-page-18829.html", import.meta.url),
  "utf8",
);

test("extractStartlistPdfUrl finds the Men Elite startlist PDF on race page 18705", () => {
  assert.equal(
    extractStartlistPdfUrl(racePage18705),
    "https://www.ucicyclocrossworldcup.com/storage/programs/file_participants/597/597.pdf?t=1798100162",
  );
});

test("extractStartlistPdfUrl returns null when the Start List section has no link", () => {
  assert.equal(extractStartlistPdfUrl(racePage18829), null);
});

test("extractStartlistPdfUrl scopes to the Start List section and handles quotes/entities", () => {
  const html = `
    <div>
      <h3 class='h3'><i class='fas fa-file-pdf'></i> Downloads</h3>
      <a href='https://example.com/unrelated.pdf'>Unrelated</a>
    </div>
    <div>
      <h3 class="h3">Start List</h3>
      <div><a target="_blank" href = " https://example.com/startlist.pdf?a=1&amp;b=2 ">Start List</a></div>
    </div>
    <div>
      <h3>Results</h3>
      <a href="https://example.com/results.pdf">Results</a>
    </div>`;
  assert.equal(
    extractStartlistPdfUrl(html),
    "https://example.com/startlist.pdf?a=1&b=2",
  );

  const noLinkYet = `
    <h2>Start List</h2>
    <div>-</div>
    <h2>Results</h2>
    <a href="https://example.com/results.pdf">Results</a>`;
  assert.equal(extractStartlistPdfUrl(noLinkYet), null);
  assert.equal(extractStartlistPdfUrl("<h1>No sections here</h1>"), null);
});

test("parseCxParticipantsPdf extracts Besançon Men Elite starters and excludes substitutes", () => {
  const names = parseCxParticipantsPdf(besanconPdf);

  assert.equal(names.length, 45);
  assert.equal(names[0], "DEL GROSSO Tibor");
  assert.ok(names.includes("NYS Thibau"));
  assert.ok(names.includes("VANTHOURENHOUT Michael"));
  assert.ok(names.includes("VAN LIEROP Danny"));
  assert.ok(names.includes("KUHN Kevin"));
  assert.ok(names.includes("ORTS LLORET Felipe"));
  assert.ok(names.includes("JUNQUERA SAN MILLAN Mario"));
  assert.ok(names.includes("KÖPSEL Jonas"));
  assert.ok(names.includes("BOROŠ Michael"));
  assert.ok(names.includes("GABRIEL Timothé"));
  assert.ok(names.includes("LELANDAIS Rémi"));

  // Rows marked S- (substitutes) are excluded.
  assert.ok(!names.includes("LEMARDELE Maxence"));
  assert.ok(!names.includes("BELLENS Jarno"));
  assert.ok(!names.includes("MERLIER Tim"));
  assert.ok(!names.some((name) => name.includes("S-")));
  // Team / country columns are not part of rider names.
  assert.ok(!names.some((name) => / (?:NED|BEL|FRA|ESP|ITA|CZE|SUI|GER|GBR|USA|DEN|CAN|SWE)$/.test(name)));
});

test("parseCxParticipantsPdf extracts only Men Elite riders from the Worlds PDF", () => {
  const names = parseCxParticipantsPdf(worldsPdf);

  assert.equal(names.length, 39);
  assert.equal(names[0], "VAN DER POEL Mathieu");
  assert.ok(names.includes("RONHAAR Pim"));
  assert.ok(names.includes("VANTHOURENHOUT Michael"));
  assert.ok(names.includes("VANDEPUTTE Niels"));
  assert.ok(names.includes("VAN DER HAAR Lars"));
  assert.ok(names.includes("JUNQUERA SAN MILLAN Mario"));
  assert.ok(names.includes("NYSTROM SPENCER Felipe Timoteo"));
  assert.ok(names.includes("BOROŠ Michael"));
  assert.ok(names.includes("LELANDAIS Rémi"));
  assert.ok(names.includes("LUKŠAS Dovydas"));

  // Substitutes (S-) are excluded.
  assert.ok(!names.includes("BERTOLINI Gioele"));
  assert.ok(!names.includes("CEOLIN Federico"));
  assert.ok(!names.includes("AGOSTINACCHIO Filippo"));
  assert.ok(!names.includes("MEEUSSEN Witse"));
  assert.ok(!names.includes("VAN DE PUTTE Victor"));
  assert.ok(!names.includes("FERDINANDE Anton"));

  // Riders from other categories (Women Elite, Women Junior, relay-only) are excluded.
  assert.ok(!names.includes("BRAND Lucinda"));
  assert.ok(!names.includes("VAN ALPHEN Aniek"));
  assert.ok(!names.includes("VAN ANROOIJ Shirin"));
  assert.ok(!names.includes("PIETERSE Puck"));
  assert.ok(!names.includes("KNOX Peggy"));
  assert.ok(!names.includes("ZEMANOVÁ Kristýna"));
  assert.ok(!names.some((name) => /\b(?:NETHERLANDS|BELGIUM|ITALY|FRANCE|GERMANY)\b/.test(name)));
});

test("parseCxParticipantsPdf throws a clear error for malformed input", () => {
  assert.throws(
    () => parseCxParticipantsPdf(new Uint8Array()),
    /Invalid PDF/,
  );
  assert.throws(
    () => parseCxParticipantsPdf(besanconPdf.subarray(0, 1200)),
    /Invalid PDF/,
  );
});
