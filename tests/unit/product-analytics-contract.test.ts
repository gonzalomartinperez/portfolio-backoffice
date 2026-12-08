import assert from "node:assert/strict";
import fc from "fast-check";
import { test } from "vitest";
import { parseProductSnapshot } from "../../src/features/analytics/adapters/validate.ts";
import { productPayload } from "../fixtures/product-analytics.ts";

const invalid = /Invalid|Duplicate/;
// biome-ignore lint/suspicious/noExplicitAny: mutation tests deliberately break the wire types
type Wire = Record<string, any>;
const clone = (): Wire => structuredClone(productPayload);

test("rejects every missing top-level and row key", () => {
  for (const key of Object.keys(productPayload)) {
    const payload = clone();
    delete payload[key];
    assert.throws(() => parseProductSnapshot(payload), invalid, key);
  }
  for (const key of Object.keys(productPayload.counts[0] ?? {})) {
    const payload = clone();
    delete payload.counts[0][key];
    assert.throws(() => parseProductSnapshot(payload), invalid, `counts.${key}`);
  }
});

test("rejects wrong types, enums, bounds, patterns and the fixed header values", () => {
  const mutations: ((payload: Wire) => void)[] = [
    (p) => (p.schema_version = 2),
    (p) => (p.window_days = 30),
    (p) => (p.counts[0].count = 0),
    (p) => (p.counts[0].count = 10001),
    (p) => (p.counts[0].count = 1.5),
    (p) => (p.counts[0].count = "3"),
    (p) => (p.counts[0].locale = "pt"),
    (p) => (p.counts[0].section = "admin"),
    (p) => (p.counts[0].event_name = "form_submit"),
    (p) => (p.counts[0].day = "2026-10-1"),
    (p) => (p.counts[0].day = "2026-02-30"),
    (p) => (p.counts[0].target = "x".repeat(33)),
    (p) => (p.counts[0].target = null),
    (p) => (p.counts = {}),
    (p) => (p.counts[0].user_agent = "leak"),
    (p) =>
      (p.counts = Array.from({ length: 8 }, (_, i) => ({
        ...p.counts[0],
        day: `2026-10-${String(10 + i)}`,
        count: 10000,
      }))),
  ];
  for (const [index, mutate] of mutations.entries()) {
    const payload = clone();
    mutate(payload);
    assert.throws(() => parseProductSnapshot(payload), invalid, `mutation ${index}`);
  }
});

test("rejects non-object input and non-plain prototypes", () => {
  for (const value of [null, undefined, 1, "x", [], [productPayload]])
    assert.throws(() => parseProductSnapshot(value), invalid);
  assert.throws(() => parseProductSnapshot(Object.create(productPayload)), invalid);
  for (const [key, inner] of Object.entries(productPayload))
    if (typeof inner === "object" && inner !== null && !Array.isArray(inner))
      assert.throws(
        () => parseProductSnapshot({ ...productPayload, [key]: Object.create(inner) }),
        invalid,
        `nested inherited ${key}`,
      );
});

test("privacy invariant: no key outside the contract ever passes", () => {
  const known = new Set(Object.keys(productPayload));
  const forbidden = fc.oneof(
    fc.constantFrom("prompt", "answer", "transcript", "token", "email", "ip", "user_id"),
    fc.string({ minLength: 1, maxLength: 12 }).filter((key) => !known.has(key)),
  );
  fc.assert(
    fc.property(forbidden, fc.jsonValue(), (key, value) => {
      const payload = Object.defineProperty(clone(), key, { value, enumerable: true });
      assert.throws(() => parseProductSnapshot(payload), invalid);
    }),
    { numRuns: Number(process.env.FC_NUM_RUNS ?? 100) },
  );
});
