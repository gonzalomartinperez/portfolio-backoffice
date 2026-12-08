import assert from "node:assert/strict";
import { test } from "vitest";
import { compileContract } from "../../src/shared/http/contract-validator.ts";

test("requireAll makes every property of closed objects required, at any depth", () => {
  const schema = {
    type: "object",
    additionalProperties: false,
    properties: {
      list: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          properties: { a: { type: "number" }, b: { type: "number" } },
        },
      },
      either: {
        anyOf: [
          {
            type: "object",
            additionalProperties: false,
            properties: { c: { type: "number" }, d: { type: "number" } },
          },
          { type: "null" },
        ],
      },
      open: {
        type: "object",
        properties: { e: { type: "number" } },
      },
    },
  };
  const full = { list: [{ a: 1, b: 2 }], either: { c: 1, d: 2 }, open: {} };
  const strict = compileContract(schema, { requireAll: true });
  assert.equal(strict(full), true);
  assert.equal(strict({ ...full, list: [{ a: 1 }] }), false);
  assert.equal(strict({ ...full, either: { c: 1 } }), false);
  assert.equal(strict({ list: [], either: null }), false);
  assert.equal(strict({ list: [], open: {} }), false);
  const loose = compileContract(schema, { requireAll: false });
  assert.equal(loose({ list: [{ a: 1 }] }), true);
  assert.equal(loose({ list: [{ a: 1, z: 1 }] }), false);
});

test("inherited keys never satisfy required, properties or additionalProperties", () => {
  const schema = {
    type: "object",
    additionalProperties: false,
    properties: {
      a: { type: "number" },
      inner: {
        type: "object",
        additionalProperties: false,
        properties: { b: { type: "number" } },
      },
    },
  };
  const own = { a: 1, inner: { b: 2 } };
  for (const requireAll of [true, false]) {
    const validate = compileContract(schema, { requireAll });
    assert.equal(validate(own), true);
    // Without `required` an object with no own keys is valid; with it, inherited keys do not count.
    assert.equal(validate(Object.create(own)), !requireAll, "top-level inherited keys");
    assert.equal(
      validate({ a: 1, inner: Object.create(own.inner) }),
      !requireAll,
      "nested inherited",
    );
  }
  // An inherited extra key is not an own property, so closed objects do not see it either way.
  const extra = Object.create({ z: 1 });
  Object.assign(extra, own);
  assert.equal(compileContract(schema, { requireAll: true })(extra), true);
});

test("closed objects without properties and primitive schema values survive the rewrite", () => {
  const validate = compileContract(
    { type: "object", additionalProperties: false },
    { requireAll: true },
  );
  assert.equal(validate({}), true);
  assert.equal(validate({ a: 1 }), false);
  // null and string leaves must be copied through untouched (null has no entries to rewrite).
  const nullable = compileContract({ enum: [null, "a"] }, { requireAll: true });
  assert.equal(nullable(null), true);
  assert.equal(nullable("a"), true);
  assert.equal(nullable("b"), false);
  const enumerated = compileContract({ enum: ["a", "b"] }, { requireAll: true });
  assert.equal(enumerated("a"), true);
  assert.equal(enumerated("c"), false);
  assert.equal(compileContract({ type: "null" }, { requireAll: true })(null), true);
});

test("compiler options: unknown keywords fail, union types and unchecked meta-schemas compile", () => {
  assert.throws(() => compileContract({ type: "object", madeUp: 1 }, { requireAll: false }));
  const union = compileContract({ type: ["string", "number"] }, { requireAll: false });
  assert.equal(union("a"), true);
  assert.equal(union(1), true);
  assert.equal(union(null), false);
  // Meta-schema validation is skipped on purpose (the schema bytes are pinned elsewhere).
  const negativeMinimum = compileContract({ type: "string", minLength: -1 }, { requireAll: false });
  assert.equal(negativeMinimum("x"), true);
  // Defaults are never applied to the checked value.
  const value: Record<string, unknown> = {};
  const defaulted = compileContract(
    { type: "object", properties: { a: { type: "number", default: 5 } } },
    { requireAll: false },
  );
  assert.equal(defaulted(value), true);
  assert.deepEqual(value, {});
});
