/// <reference types="node" />
import { afterEach, mock, test } from "node:test";
import assert from "node:assert/strict";
import { fetchText } from "../src/fetch.js";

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
