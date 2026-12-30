/// <reference types="node" />
import { afterEach, mock, test } from "node:test";
import assert from "node:assert/strict";
import {
  fetchBytes,
  fetchBytesIfPresent,
  fetchText,
} from "../src/fetch.js";

afterEach(() => {
  mock.restoreAll();
});

test("fetchText returns response text on 200", async () => {
  let requestedUrl: string | undefined;
  let requestedSignal: AbortSignal | null | undefined;

  mock.method(
    globalThis,
    "fetch",
    async (input: string | URL | Request, init?: RequestInit) => {
      requestedUrl = String(input);
      requestedSignal = init?.signal ?? undefined;
      return new Response("page body", { status: 200 });
    },
  );

  const text = await fetchText("https://example.test/ok");

  assert.equal(text, "page body");
  assert.equal(requestedUrl, "https://example.test/ok");
  assert.ok(requestedSignal instanceof AbortSignal);
});

test("fetchText throws with status details on non-2xx responses", async () => {
  mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response("nope", { status: 500, statusText: "Internal Server Error" }),
  );

  await assert.rejects(
    fetchText("https://example.test/fail"),
    new Error(
      "GET https://example.test/fail failed: 500 Internal Server Error",
    ),
  );
});

test("fetchText wraps network failures in a clear error", async () => {
  mock.method(globalThis, "fetch", async () => {
    throw new TypeError("fetch failed");
  });

  await assert.rejects(
    fetchText("https://example.test/down"),
    new Error("GET https://example.test/down failed: fetch failed"),
  );
});

test("fetchBytes returns response bytes on 200", async () => {
  let requestedUrl: string | undefined;
  let requestedSignal: AbortSignal | null | undefined;
  const body = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x00, 0xff]);

  mock.method(
    globalThis,
    "fetch",
    async (input: string | URL | Request, init?: RequestInit) => {
      requestedUrl = String(input);
      requestedSignal = init?.signal ?? undefined;
      return new Response(body, {
        status: 200,
        headers: { "content-type": "application/pdf" },
      });
    },
  );

  const bytes = await fetchBytes("https://example.test/file.pdf");

  assert.ok(bytes instanceof Uint8Array);
  assert.deepEqual(Array.from(bytes), Array.from(body));
  assert.equal(requestedUrl, "https://example.test/file.pdf");
  assert.ok(requestedSignal instanceof AbortSignal);
});

test("fetchBytes throws with status details on non-2xx responses", async () => {
  mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response("nope", { status: 404, statusText: "Not Found" }),
  );

  await assert.rejects(
    fetchBytes("https://example.test/missing.pdf"),
    new Error(
      "GET https://example.test/missing.pdf failed: 404 Not Found",
    ),
  );
});

test("fetchBytes wraps network failures in a clear error", async () => {
  mock.method(globalThis, "fetch", async () => {
    throw new TypeError("fetch failed");
  });

  await assert.rejects(
    fetchBytes("https://example.test/down.pdf"),
    new Error("GET https://example.test/down.pdf failed: fetch failed"),
  );
});

test("fetchBytesIfPresent returns response bytes on 200", async () => {
  let requestedUrl: string | undefined;
  let requestedSignal: AbortSignal | null | undefined;
  const body = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]);

  mock.method(
    globalThis,
    "fetch",
    async (input: string | URL | Request, init?: RequestInit) => {
      requestedUrl = String(input);
      requestedSignal = init?.signal ?? undefined;
      return new Response(body, { status: 200 });
    },
  );

  const bytes = await fetchBytesIfPresent(
    "https://example.test/optional.pdf",
  );

  assert.ok(bytes instanceof Uint8Array);
  assert.deepEqual(Array.from(bytes), Array.from(body));
  assert.equal(requestedUrl, "https://example.test/optional.pdf");
  assert.ok(requestedSignal instanceof AbortSignal);
});

test("fetchBytesIfPresent returns null on 404", async () => {
  mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response("nope", { status: 404, statusText: "Not Found" }),
  );

  assert.equal(
    await fetchBytesIfPresent("https://example.test/missing.pdf"),
    null,
  );
});

test("fetchBytesIfPresent throws with status details on non-404 non-2xx", async () => {
  mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response("nope", { status: 500, statusText: "Internal Server Error" }),
  );

  await assert.rejects(
    fetchBytesIfPresent("https://example.test/error.pdf"),
    new Error(
      "GET https://example.test/error.pdf failed: 500 Internal Server Error",
    ),
  );
});

test("fetchBytesIfPresent wraps network failures in a clear error", async () => {
  mock.method(globalThis, "fetch", async () => {
    throw new TypeError("fetch failed");
  });

  await assert.rejects(
    fetchBytesIfPresent("https://example.test/down.pdf"),
    new Error("GET https://example.test/down.pdf failed: fetch failed"),
  );
});
