/// <reference types="node" />
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { extractPdfPages } from "../src/pdf.js";

const besanconPdf = readFileSync(
  new URL("../../test/fixtures/cx-world-cup-besancon-2026.pdf", import.meta.url),
);
const worldsPdf = readFileSync(
  new URL("../../test/fixtures/cx-worlds-hulst-2026.pdf", import.meta.url),
);

test("extractPdfPages extracts positioned text from a one-page ChronoRace PDF", () => {
  const pages = extractPdfPages(besanconPdf);

  assert.equal(pages.length, 1);
  assert.equal(pages[0].pageNumber, 1);
  assert.ok(pages[0].width > 500);
  assert.ok(pages[0].height > 800);
  assert.ok(pages[0].chunks.length > 400);

  const nameChunks = pages[0].chunks.filter((chunk) => chunk.text === "NYS Thibau");
  assert.equal(nameChunks.length, 1);
  assert.ok(nameChunks[0].fontSize > 6);
  assert.ok(nameChunks[0].x > 0 && nameChunks[0].x < pages[0].width);
  assert.ok(nameChunks[0].y > 0 && nameChunks[0].y < pages[0].height);

  const startTimeLine = pages[0].chunks.filter(
    (chunk) => Math.abs(chunk.y - 690) < 20 && /Start time/.test(chunk.text),
  );
  assert.ok(startTimeLine.length > 0);
});

test("extractPdfPages decodes category headers and all pages of the Worlds PDF", () => {
  const pages = extractPdfPages(worldsPdf);

  assert.equal(pages.length, 10);
  assert.deepEqual(
    pages.map((page) => page.pageNumber),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
  );

  const pageText = (pageNumber: number) =>
    pages[pageNumber - 1].chunks.map((chunk) => chunk.text).join(" ");

  assert.match(pageText(6), /omen Elite/);
  assert.match(pageText(10), /Men Elite/);
  assert.match(pageText(5), /Men Under 23/);
});

test("extractPdfPages throws clear errors on malformed and truncated PDFs", () => {
  assert.throws(
    () => extractPdfPages(new Uint8Array()),
    /Invalid PDF: missing %PDF- header/,
  );
  assert.throws(
    () => extractPdfPages(new TextEncoder().encode("not a PDF at all")),
    /Invalid PDF: missing %PDF- header/,
  );
  assert.throws(
    () => extractPdfPages(besanconPdf.subarray(0, 1200)),
    /Invalid PDF/,
  );

  const corruptStreamPdf = new TextEncoder().encode(
    [
      "%PDF-1.4",
      "1 0 obj",
      "<< /Type /Catalog /Pages 2 0 R >>",
      "endobj",
      "2 0 obj",
      "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
      "endobj",
      "3 0 obj",
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Contents 4 0 R >>",
      "endobj",
      "4 0 obj",
      "<< /Length 10 /Filter /FlateDecode >>",
      "stream",
      "notzlibdat",
      "endstream",
      "endobj",
    ].join("\n"),
  );
  assert.throws(
    () => extractPdfPages(corruptStreamPdf),
    /Invalid PDF: failed to inflate stream/,
  );
});
