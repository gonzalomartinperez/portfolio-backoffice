import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import fc from "fast-check";
import { test } from "vitest";
import { parseProductReport } from "../../src/features/analytics/adapters/validate-report.ts";
import { defaultReportSelection } from "../../src/features/analytics/domain/report.ts";
import { productReportPayload } from "../fixtures/product-report.ts";

// biome-ignore lint/suspicious/noExplicitAny: mutation tests deliberately break the wire types
type Wire = Record<string, any>;
const clone = (): Wire => structuredClone(productReportPayload());
const parse = (payload: unknown) => parseProductReport(payload, defaultReportSelection);

test("committed v2 schema is present for the validator", () => {
  assert.ok(readdirSync("contracts/assistant-api").includes("product-analytics-v2.schema.json"));
});

test("rejects every missing top-level key", () => {
  for (const key of Object.keys(productReportPayload())) {
    const payload = clone();
    delete payload[key];
    assert.throws(() => parse(payload), Error, key);
  }
});

test("rejects wrong types, enums, bounds, fixed header values and nested extra keys", () => {
  const mutations: ((payload: Wire) => void)[] = [
    (p) => (p.schema_version = 1),
    (p) => (p.project = "pequeverso"),
    (p) => (p.timezone = "America/Argentina/Buenos_Aires"),
    (p) => (p.retention_days = 30),
    (p) => (p.grid_size = 16),
    (p) => (p.minimum_bucket = 1),
    (p) => (p.coverage = "all_events"),
    (p) => (p.layout_revision = "portfolio-v2"),
    (p) => (p.country_collection = "geoip"),
    (p) => (p.selection.period = "year"),
    (p) => (p.selection.offset = 3),
    (p) => (p.selection.viewport = "tv"),
    (p) => (p.selection.user = "leak"),
    (p) => (p.window.partial = "yes"),
    (p) => (p.window.start = "2026-10-1"),
    (p) => (p.window.end = "2026-02-30"),
    (p) => (p.generated_at = "not a time"),
    (p) => (p.generated_at = "2026-10-18T12:00:00Z".padEnd(41, "0")),
    (p) => (p.totals.page_views = -1),
    (p) => (p.totals.page_views = 310001),
    (p) => (p.totals.page_views = 1.5),
    (p) => (p.totals.extra = 1),
    (p) => (p.daily[0].count = 10001),
    (p) => (p.daily = Array.from({ length: 32 }, () => p.daily[0])),
    (p) => (p.countries[0].country = "XX"),
    (p) => (p.countries[0].count = 0),
    (p) => (p.sections[0].section = "admin"),
    (p) => (p.regions[0].region_id = "nowhere"),
    (p) => (p.cells = [{ x: 8, y: 0, count: 3 }]),
    (p) => (p.cells = [{ x: 0, y: 0, count: 2 }]),
    (p) => (p.cells = Array.from({ length: 65 }, (_, i) => ({ x: i % 8, y: 0, count: 3 }))),
    (p) => (p.actions[0].target = "unknown-target"),
    (p) => (p.actions[0].locale = "pt"),
    (p) => (p.actions[0].ip = "leak"),
    (p) => (p.actions = Array.from({ length: 129 }, () => p.actions[0])),
    (p) => (p.selected_region_exposures = "5"),
    (p) => (p.daily = {}),
    (p) => (p.generated_at = "2026-10-18T24:00:00Z"),
    (p) => (p.generated_at = "2026-10-18T12:60:00Z"),
    (p) => (p.first_observed_at = "2026-10-17T12:00:60Z"),
    (p) => (p.last_observed_at = "2026-02-31T12:00:00Z"),
    (p) => (p.countries = [{ country: "AR", count: 2 }, ...p.countries.slice(1)]),
    (p) => (p.totals.public_clicks += 1),
    (p) => (p.suppressed_cell_clicks += 1),
    (p) => (p.countries = [...p.countries, p.countries[0]]),
  ];
  for (const [index, mutate] of mutations.entries()) {
    const payload = clone();
    mutate(payload);
    assert.throws(() => parse(payload), Error, `mutation ${index}`);
  }
});

test("rejects non-object input and non-plain prototypes", () => {
  for (const value of [null, undefined, 1, "x", [], [productReportPayload()]])
    assert.throws(() => parse(value));
  assert.throws(() => parse(Object.create(productReportPayload())));
  const payload = productReportPayload();
  let nestedChecked = 0;
  for (const [key, inner] of Object.entries(payload))
    if (typeof inner === "object" && inner !== null && !Array.isArray(inner)) {
      nestedChecked += 1;
      assert.throws(
        () => parse({ ...payload, [key]: Object.create(inner) }),
        Error,
        `nested inherited ${key}`,
      );
    }
  assert.ok(nestedChecked > 0);
});

test("accepts the supported selections and the expected-selection check still bites", () => {
  assert.equal(parse(productReportPayload()).totals.views, 4);
  assert.throws(
    () => parseProductReport(productReportPayload(), { ...defaultReportSelection, period: "week" }),
    /Unexpected aggregate selection/,
  );
});

test("privacy invariant: no key outside the contract ever passes", () => {
  const known = new Set(Object.keys(productReportPayload()));
  const forbidden = fc.oneof(
    fc.constantFrom("prompt", "answer", "transcript", "token", "email", "ip", "user_id"),
    fc.string({ minLength: 1, maxLength: 12 }).filter((key) => !known.has(key)),
  );
  fc.assert(
    fc.property(forbidden, fc.jsonValue(), (key, value) => {
      const payload = Object.defineProperty(clone(), key, { value, enumerable: true });
      assert.throws(() => parse(payload));
    }),
    { numRuns: Number(process.env.FC_NUM_RUNS ?? 100) },
  );
});
