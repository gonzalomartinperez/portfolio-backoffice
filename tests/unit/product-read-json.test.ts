import assert from "node:assert/strict";
import { test } from "vitest";
import { readProductJson } from "../../src/features/analytics/adapters/read-json.ts";

test("private read adapter requires credentials and a bare http(s) origin", async () => {
  const ok = { enabled: true, origin: "http://private:8000", token: "t" };
  let calls = 0;
  const request = async () => {
    calls++;
    return Response.json({ a: 1 });
  };
  assert.deepEqual(await readProductJson({ ...ok, enabled: false, request }, "v1"), {
    kind: "disabled",
  });
  for (const config of [
    { ...ok, origin: undefined },
    { ...ok, origin: "" },
    { ...ok, token: undefined },
    { ...ok, token: "" },
    { ...ok, origin: "ftp://private/" },
    { ...ok, origin: "https://u@private/" },
    { ...ok, origin: "https://:p@private/" },
    { ...ok, origin: "https://private/#x" },
    { ...ok, origin: "https://private/?x=1" },
  ])
    assert.deepEqual(await readProductJson({ ...config, request }, "v1"), { kind: "unavailable" });
  assert.equal(calls, 0);
  let seen: { url: string; init: RequestInit | undefined } | undefined;
  const result = await readProductJson(
    {
      ...ok,
      origin: "https://private",
      request: async (url, init) => {
        seen = { url: String(url), init };
        return Response.json({ a: 1 });
      },
    },
    "v2",
    new URLSearchParams({ period: "day" }),
  );
  assert.deepEqual(result, { kind: "available", value: { a: 1 } });
  assert.equal(seen?.url, "https://private/internal/ops/v2/product-analytics?period=day");
  const headers = new Headers(seen?.init?.headers);
  assert.equal(headers.get("authorization"), "Bearer t");
  assert.equal(headers.get("accept"), "application/json");
  assert.equal(seen?.init?.cache, "no-store");
  assert.equal(seen?.init?.credentials, "omit");
  assert.equal(seen?.init?.redirect, "error");
  // http origins are allowed as well.
  assert.equal((await readProductJson({ ...ok, request }, "v1")).kind, "available");
});

test("a failing response body is cancelled before reporting unavailable", async () => {
  let cancelled = false;
  const body = new ReadableStream({
    cancel() {
      cancelled = true;
    },
  });
  const result = await readProductJson(
    {
      enabled: true,
      origin: "http://private:8000",
      token: "t",
      request: async () => new Response(body, { status: 500 }),
    },
    "v1",
  );
  assert.deepEqual(result, { kind: "unavailable" });
  assert.equal(cancelled, true);
  // A bodyless failure must not throw either.
  assert.deepEqual(
    await readProductJson(
      {
        enabled: true,
        origin: "http://private:8000",
        token: "t",
        request: async () => new Response(null, { status: 500 }),
      },
      "v1",
    ),
    { kind: "unavailable" },
  );
});

test("an error status is unavailable even when the body is valid JSON", async () => {
  for (const status of [301, 404, 500, 503])
    assert.deepEqual(
      await readProductJson(
        {
          enabled: true,
          origin: "http://private:8000",
          token: "t",
          request: async () => Response.json({ ok: true }, { status }),
        },
        "v1",
      ),
      { kind: "unavailable" },
      String(status),
    );
});
