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
const racePageZonhoven = readFileSync(
  new URL("../../test/fixtures/cx-world-cup-race-page.html", import.meta.url),
  "utf8",
);
const racePageNoLink = readFileSync(
  new URL(
    "../../test/fixtures/cx-world-cup-race-page-no-link.html",
    import.meta.url,
  ),
  "utf8",
);

test("extractStartlistPdfUrl finds the Men Elite participants PDF on the Zonhoven race page", () => {
  assert.equal(
    extractStartlistPdfUrl(racePageZonhoven),
    "https://www.ucicyclocrossworldcup.com/storage/programs/file_participants/605/605.pdf?t=1798561860",
  );
});

test("extractStartlistPdfUrl returns null when Men Elite has no participants link yet", () => {
  assert.equal(extractStartlistPdfUrl(racePageNoLink), null);
});

test("extractStartlistPdfUrl scopes to Men Elite and handles quotes/entities", () => {
  const html = `
    <div class="next-race-programma-events">
      <p class="next-race-programma-title">Women Elite</p>
      <p>13:40</p>
      <div class="button-group">
        <a href="https://example.com/women.pdf">Participants</a>
      </div>
      <p class="next-race-programma-title">Men Elite</p>
      <p>15:10</p>
      <div class="button-group">
        <a target="_blank" href = ' https://example.com/men.pdf?a=1&amp;b=2 '>Participants</a>
      </div>
    </div>
    <div class="downloads">
      <p class="next-race-programma-title">Results</p>
      <a href="https://example.com/results.pdf">Results</a>
    </div>`;
  assert.equal(
    extractStartlistPdfUrl(html),
    "https://example.com/men.pdf?a=1&b=2",
  );

  const womenOnly = `
    <div class="next-race-programma-events">
      <p class="next-race-programma-title">Women Elite</p>
      <p>13:40</p>
      <div class="button-group">
        <a href="https://example.com/women.pdf">Participants</a>
      </div>
      <p class="next-race-programma-title">Men Elite</p>
      <p>15:10</p>
    </div>
    <div class="downloads"><a href="https://example.com/other.pdf">Other</a></div>`;
  assert.equal(extractStartlistPdfUrl(womenOnly), null);
  assert.equal(extractStartlistPdfUrl("<div>No programme here</div>"), null);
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
