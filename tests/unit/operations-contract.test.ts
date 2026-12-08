import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import fc from "fast-check";
import { test } from "vitest";
import { parseOperationalSnapshot } from "../../src/features/operations/adapters/validate.ts";
import { operationalPayload } from "../fixtures/operations.ts";

const invalid = /Invalid operational payload/;
// biome-ignore lint/suspicious/noExplicitAny: mutation tests deliberately break the wire types
type Wire = Record<string, any>;
const clone = (): Wire => structuredClone(operationalPayload);

test("the committed upstream example is accepted", () => {
  const example = JSON.parse(
    readFileSync("contracts/assistant-api/operations.example.json", "utf8"),
  );
  assert.equal(parseOperationalSnapshot(example).executions.total, 3);
});

test("rejects every missing required key", () => {
  for (const key of Object.keys(operationalPayload)) {
    const payload = clone();
    delete payload[key];
    assert.throws(() => parseOperationalSnapshot(payload), invalid, key);
  }
  for (const section of ["knowledge", "executions", "usage"] as const)
    for (const key of Object.keys(operationalPayload[section])) {
      const payload = clone();
      delete payload[section][key];
      assert.throws(() => parseOperationalSnapshot(payload), invalid, `${section}.${key}`);
    }
});

test("rejects wrong types, bounds, enums, patterns and nested extra keys", () => {
  const mutations: ((payload: Wire) => void)[] = [
    (p) => (p.availability = "up"),
    (p) => (p.knowledge.state = "ancient"),
    (p) => (p.executions.total = 1.5),
    (p) => (p.executions.total = -1),
    (p) => (p.executions.total = 1e13),
    (p) => (p.executions.first_token_p50_ms = "320"),
    (p) => (p.usage.input_tokens = 0.5),
    (p) => (p.usage.pricing_revision = "has space"),
    (p) => (p.api_commit = "A".repeat(40)),
    (p) => (p.traces[0].id = "xyz"),
    (p) => (p.traces[0].outcome = "timeout"),
    (p) => (p.traces[0].stages[0].name = "prompt"),
    (p) => (p.traces[0].stages[0].prompt = "leak"),
    (p) => (p.traces[0].answer = "leak"),
    (p) => (p.usage.email = "a@b.c"),
    (p) => (p.traces[0].stages = Array.from({ length: 17 }, () => p.traces[0].stages[0])),
    (p) => (p.observed_at = "yesterday"),
    (p) => (p.observed_at = "2026-13-45T99:99:99Z"),
    (p) => (p.knowledge.indexed_at = "x".repeat(41)),
    (p) => (p.executions.completed = p.executions.total),
    (p) => (p.traces = {}),
  ];
  for (const [index, mutate] of mutations.entries()) {
    const payload = clone();
    mutate(payload);
    assert.throws(() => parseOperationalSnapshot(payload), invalid, `mutation ${index}`);
  }
});

test("rejects non-object input and non-plain prototypes", () => {
  for (const value of [null, undefined, 1, "x", [], [operationalPayload]])
    assert.throws(() => parseOperationalSnapshot(value), invalid);
  assert.throws(
    () => parseOperationalSnapshot(Object.create(operationalPayload)),
    invalid,
    "inherited keys",
  );
  const nested = { ...operationalPayload, usage: Object.create(operationalPayload.usage) };
  assert.throws(() => parseOperationalSnapshot(nested), invalid, "nested inherited keys");
});

test("privacy invariant: no key outside the contract ever passes", () => {
  const known = new Set(Object.keys(operationalPayload));
  const forbidden = fc.oneof(
    fc.constantFrom("prompt", "answer", "transcript", "token", "email", "message", "ip"),
    fc.string({ minLength: 1, maxLength: 12 }).filter((key) => !known.has(key)),
  );
  fc.assert(
    fc.property(forbidden, fc.jsonValue(), (key, value) => {
      const payload = Object.defineProperty(clone(), key, { value, enumerable: true });
      assert.throws(() => parseOperationalSnapshot(payload), invalid);
    }),
    { numRuns: Number(process.env.FC_NUM_RUNS ?? 100) },
  );
});

test("still accepts boundary values the hand validator accepted", () => {
  const payload = clone();
  payload.executions = {
    total: 1e12,
    completed: 1e12,
    cancelled: 0,
    failed: 0,
    first_token_p50_ms: null,
    first_token_p95_ms: null,
  };
  payload.observed_at = "2026-10-04T12:00:00+02:00";
  payload.traces = [];
  const parsed = parseOperationalSnapshot(payload);
  assert.equal(parsed.executions.total, 1e12);
  assert.equal(parsed.executions.firstTokenP50Ms, null);
  assert.deepEqual(parsed.traces, []);
  const mapped = parseOperationalSnapshot(clone());
  assert.deepEqual(
    mapped.traces[0]?.stages.map((stage) => stage.id),
    mapped.traces[0]?.stages.map((_, index) => String(index)),
  );
  assert.equal(mapped.traces[0]?.startedAt, operationalPayload.traces[0]?.started_at);
});

test("privacy invariant: nested objects are closed too", () => {
  const parents: ((payload: Wire) => Wire)[] = [
    (p) => p.knowledge,
    (p) => p.executions,
    (p) => p.usage,
    (p) => p.traces[0],
    (p) => p.traces[0].stages[0],
  ];
  fc.assert(
    fc.property(
      fc.constantFrom(...parents.keys()),
      fc.constantFrom("prompt", "answer", "email", "token", "ip"),
      fc.jsonValue(),
      (which, key, value) => {
        const payload = clone();
        Object.defineProperty(parents[which]?.(payload), key, { value, enumerable: true });
        assert.throws(() => parseOperationalSnapshot(payload), invalid);
      },
    ),
    { numRuns: Number(process.env.FC_NUM_RUNS ?? 100) },
  );
});
