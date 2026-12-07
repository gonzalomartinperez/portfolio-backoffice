import assert from "node:assert/strict";
import { test } from "vitest";
import {
  day,
  member,
  object,
  timestamp,
  unique,
} from "../../src/features/analytics/adapters/report-values.ts";

const rejects = (run: () => unknown, message: string) =>
  assert.throws(run, (error) => error instanceof Error && error.message === message);

test("object accepts exactly the listed keys and copies them", () => {
  const input = { a: 1, b: "x" };
  const result = object(input, ["a", "b"]);
  assert.deepEqual(result, { a: 1, b: "x" });
  assert.notEqual(result, input);
  for (const value of [null, undefined, 0, "", "text", true, [], [{ a: 1 }]])
    rejects(() => object(value, ["a"]), "Invalid aggregate object");
  for (const value of [{}, { a: 1, b: 2 }, { b: 1 }, { a: 1, c: 1 }])
    rejects(() => object(value, ["a"]), "Invalid aggregate fields");
  // Missing key with the right key count must be rejected by the presence check, not the count.
  rejects(() => object({ a: 1, c: 2 }, ["a", "b"]), "Invalid aggregate fields");
  assert.deepEqual(object({}, []), {});
});

test("member returns only exact members and reports the dimension error", () => {
  assert.equal(member(["x", "y"], "y"), "y");
  for (const value of ["z", "", "X", 1, null, undefined, ["x"]])
    rejects(() => member(["x", "y"], value), "Invalid aggregate dimension");
});

test("day accepts only real calendar dates in YYYY-MM-DD form", () => {
  assert.equal(day("2024-02-29"), "2024-02-29");
  for (const value of [
    20260101,
    null,
    "2026-1-01",
    "2026-02-30",
    "2025-02-29",
    "2026-13-01",
    "2026-01-01T00:00:00Z",
    " 2026-01-01",
    "2026-01-01 ",
    "x2026-01-01",
    "2026-01-011",
    "",
  ])
    rejects(() => day(value), "Invalid aggregate date");
  // Date.parse accepts this month-overflow day; only the round trip rejects it.
  rejects(() => day("2026-04-31"), "Invalid aggregate date");
});

test("timestamp accepts null and bounded RFC 3339 instants only", () => {
  assert.equal(timestamp(null), null);
  for (const value of [
    "2026-10-18T12:00:00Z",
    "2026-10-18T12:00:00.1Z",
    "2026-10-18T12:00:00.123456Z",
    "2026-10-18T12:00:00+02:00",
    "2026-10-18T12:00:00-05:30",
    "2026-10-18T23:59:59Z",
    "2026-10-18T00:00:00Z",
  ])
    assert.equal(timestamp(value), value);
  for (const value of [
    undefined,
    5,
    "2026-10-18",
    "2026-10-18T12:00:00",
    "2026-10-18 12:00:00Z",
    "x2026-10-18T12:00:00Z",
    "2026-10-18T12:00:00Zx",
    "2026-10-18T12:00:00.Z",
    "2026-10-18T12:00:00.1234567Z",
    "2026-10-18T12:00:00.1a Z",
    "2026-10-18T12:00:00.aZ",
    "2026-10-18T12:00:00+0200",
    "2026-10-18T12:00:00*02:00",
    "2026-10-18T12:00:00+02:0",
    "2026-10-18T24:00:00Z",
    "2026-10-18T12:60:00Z",
    "2026-10-18T12:00:60Z",
    "2026-10-18T25:00:00Z",
    "2026-10-18T12:00:00.123456+02:00xxxxxxxxxxxxxxx",
  ])
    rejects(() => timestamp(value), "Invalid aggregate timestamp");
  rejects(() => timestamp("2026-02-31T12:00:00Z"), "Invalid aggregate date");
});

test("unique rejects a repeated identity and keeps first-seen order", () => {
  assert.deepEqual(
    unique([{ k: "a" }, { k: "b" }], (v) => v.k),
    [{ k: "a" }, { k: "b" }],
  );
  assert.deepEqual(
    unique([], () => "x"),
    [],
  );
  rejects(() => unique([{ k: "a" }, { k: "a" }], (v) => v.k), "Duplicate aggregate bucket");
  // Identities that only collide for a constant key function.
  rejects(() => unique([1, 2], () => "same"), "Duplicate aggregate bucket");
  const seen: string[] = [];
  unique([1, 2, 3], (v) => {
    seen.push(String(v));
    return String(v);
  });
  assert.deepEqual(seen, ["1", "2", "3"]);
});
