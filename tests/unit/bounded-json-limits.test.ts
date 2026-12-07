import assert from "node:assert/strict";
import { test } from "vitest";
import { readBoundedJson } from "../../src/shared/http/bounded-json.ts";

const json = (body: BodyInit | null, headers: Record<string, string> = {}) =>
  new Response(body, { headers: { "content-type": "application/json", ...headers } });
const rejects = (promise: Promise<unknown>, message: string) =>
  assert.rejects(promise, (error) => error instanceof Error && error.message === message);

test("content type is compared on the media type only, trimmed and case-insensitive", async () => {
  for (const type of [
    "application/json",
    "Application/JSON",
    "application/json; charset=utf-8",
    " application/json ; charset=utf-8",
  ])
    assert.deepEqual(await readBoundedJson(json("[1]", { "content-type": type })), [1]);
  for (const type of ["text/plain", "application/jsonx", "application/json-seq", ""])
    await rejects(
      readBoundedJson(new Response("[1]", { headers: { "content-type": type } })),
      "Invalid JSON response",
    );
  // A byte body carries no content type at all, unlike a string body.
  const bare = new Response(new Uint8Array([49]));
  assert.equal(bare.headers.get("content-type"), null);
  await rejects(readBoundedJson(bare), "Invalid JSON response");
});

test("a declared length above the limit is refused before reading, equal is allowed", async () => {
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode("[1]"));
      controller.close();
    },
    cancel() {
      cancelled = true;
    },
  });
  await rejects(
    readBoundedJson(json(body, { "content-length": "17" }), 16),
    "Invalid JSON response",
  );
  assert.equal(cancelled, true);
  assert.deepEqual(await readBoundedJson(json("[1]", { "content-length": "16" }), 16), [1]);
  assert.deepEqual(await readBoundedJson(json("[1]", { "content-length": "0" }), 16), [1]);
});

test("a missing body is an invalid response, not a type error", async () => {
  await rejects(readBoundedJson(json(null)), "Invalid JSON response");
});

test("the streamed size limit is inclusive and reported with its own message", async () => {
  const exact = `[${"1".repeat(14)}]`;
  assert.equal(exact.length, 16);
  assert.deepEqual(await readBoundedJson(json(exact), 16), [Number("1".repeat(14))]);
  await rejects(readBoundedJson(json(`[${"1".repeat(15)}]`), 16), "JSON response limit");
});

test("multi-byte characters split across chunks decode intact", async () => {
  const bytes = new TextEncoder().encode(JSON.stringify("ñ€"));
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const byte of bytes) controller.enqueue(new Uint8Array([byte]));
      controller.close();
    },
  });
  assert.equal(await readBoundedJson(json(body)), "ñ€");
});

test("invalid UTF-8 is rejected instead of being replaced", async () => {
  const bytes = new Uint8Array([0x22, 0xff, 0x22]);
  await assert.rejects(readBoundedJson(json(bytes)), TypeError);
});
