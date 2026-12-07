import assert from "node:assert/strict";
import { test } from "vitest";
import { parseProductReport } from "../../src/features/analytics/adapters/validate-report.ts";
import {
  defaultReportSelection,
  type ReportSelection,
} from "../../src/features/analytics/domain/report.ts";
import { productReportPayload } from "../fixtures/product-report.ts";

// The fixture is a month window of 2026-10 observed on 2026-10-18T12:00:00Z.
type Payload = ReturnType<typeof productReportPayload>;
const base = () => structuredClone(productReportPayload());
const parse = (payload: unknown, expected: ReportSelection = defaultReportSelection) =>
  parseProductReport(payload, expected);
const rejects = (payload: unknown, message: string, expected?: ReportSelection) =>
  assert.throws(
    () => parse(payload, expected),
    (error) => error instanceof Error && error.message === message,
    message,
  );
const action = (over: Record<string, unknown> = {}) => ({
  event_name: "cv_link_open",
  section: "cv",
  locale: "en",
  target: "en",
  count: 2,
  ...over,
});

test("selection must be accepted field by field against the request", () => {
  const other = (over: Partial<ReportSelection>) => ({ ...defaultReportSelection, ...over });
  for (const over of [
    { period: "day" as const },
    { offset: 1 as const },
    { section: "about" as const, region: "about-story" as const },
    { region: "site-header" as const },
    { viewport: "mobile" as const },
    { eventLocale: "en" as const },
  ])
    rejects(
      productReportPayload(other(over)),
      "Unexpected aggregate selection",
      defaultReportSelection,
    );
});

test("window bounds are strict and the span is capped at 31 days", () => {
  const payload = base();
  const window = (start: string, end: string, partial: unknown = true) => ({
    ...payload,
    window: { start, end, partial },
  });
  rejects(window("2026-10-18", "2026-10-18"), "Invalid calendar window");
  rejects(window("2026-10-19", "2026-10-18"), "Invalid calendar window");
  rejects(window("2026-09-01", "2026-10-03"), "Invalid calendar window");
  // Calendar mismatches are reported separately from malformed windows.
  rejects(window("2026-10-02", "2026-11-01"), "Unexpected calendar window");
  rejects(window("2026-10-01", "2026-10-31"), "Unexpected calendar window");
  rejects(window("2026-10-01", "2026-11-01", false), "Unexpected calendar window");
  assert.equal(parse(payload).window.end, "2026-11-01");
});

test("observation timeline is all-or-nothing and ordered", () => {
  const payload = base();
  const timeline = (over: Record<string, unknown>) => ({ ...payload, ...over });
  rejects(timeline({ first_observed_at: null }), "Invalid observation timeline");
  rejects(timeline({ last_observed_at: null }), "Invalid observation timeline");
  rejects(
    timeline({
      first_observed_at: "2026-10-18T12:00:01Z",
      last_observed_at: "2026-10-18T12:00:00Z",
    }),
    "Invalid observation timeline",
  );
  rejects(timeline({ last_observed_at: "2026-10-18T12:00:01Z" }), "Invalid observation timeline");
  const empty = timeline({ first_observed_at: null, last_observed_at: null });
  const parsed = parse(empty);
  assert.equal(parsed.firstObservedAt, null);
  assert.equal(parsed.lastObservedAt, null);
  // Equal instants are allowed on both comparisons.
  const equal = parse(
    timeline({
      first_observed_at: "2026-10-18T12:00:00Z",
      last_observed_at: "2026-10-18T12:00:00Z",
    }),
  );
  assert.equal(equal.firstObservedAt, "2026-10-18T12:00:00Z");
});

test("daily dates stay inside the window and never after the observed instant", () => {
  const payload = base();
  const daily = (value: unknown, source: Payload = payload) => ({ ...source, daily: value });
  for (const date of ["2026-09-30", "2026-11-01", "2026-10-19"])
    rejects(daily([{ day: date, count: 1 }]), "Date outside aggregate window");
  // A past window ends before the observed day, so only the exclusive end rejects its end date.
  const past = { ...defaultReportSelection, offset: 1 as const };
  const pastPayload = productReportPayload(past);
  rejects(
    { ...pastPayload, daily: [{ day: "2026-10-01", count: 1 }] },
    "Date outside aggregate window",
    past,
  );
  // The observed day itself is accepted, also when the observation is exactly at midnight.
  const midnight = {
    ...payload,
    generated_at: "2026-10-18T00:00:00Z",
    first_observed_at: "2026-10-17T12:00:00Z",
    last_observed_at: "2026-10-18T00:00:00Z",
    daily: [
      { day: "2026-10-17", count: 3 },
      { day: "2026-10-18", count: 1 },
    ],
  };
  assert.equal(parse(midnight).days.length, 2);
});

test("country buckets: known labels only, small counts suppressed except placeholders", () => {
  const payload = base();
  const countries = (value: unknown) => ({ ...payload, countries: value });
  rejects(
    countries([
      { country: "AR", count: 2 },
      { country: "unknown", count: 2 },
    ]),
    "Unsuppressed country bucket",
  );
  const withheld = parse(
    countries([
      { country: "AR", count: 3 },
      { country: "withheld", count: 1 },
    ]),
  );
  assert.deepEqual(withheld.countries, [
    { country: "AR", views: 3 },
    { country: "withheld", views: 1 },
  ]);
});

test("sections and regions must be complete", () => {
  const payload = base();
  rejects({ ...payload, sections: payload.sections.slice(1) }, "Incomplete section aggregates");
  rejects({ ...payload, regions: payload.regions.slice(1) }, "Incomplete region aggregates");
});

test("heatmap cells are keyed by position and must reconcile with the region clicks", () => {
  const payload = base();
  const clicks = 10;
  const consistent = {
    ...payload,
    totals: { ...payload.totals, public_clicks: clicks },
    sections: payload.sections.map((row) =>
      row.section === "home" ? { ...row, public_clicks: clicks } : row,
    ),
    regions: payload.regions.map((row) =>
      row.region_id === "home-featured" ? { ...row, public_clicks: clicks } : row,
    ),
    cells: [
      { x: 2, y: 3, count: 3 },
      { x: 2, y: 4, count: 3 },
      { x: 3, y: 3, count: 3 },
    ],
    suppressed_cell_clicks: 1,
  };
  assert.equal(parse(consistent).cells.length, 3);
  rejects(
    { ...consistent, cells: [consistent.cells[0], consistent.cells[0]] },
    "Duplicate aggregate bucket",
  );
  rejects({ ...consistent, suppressed_cell_clicks: 2 }, "Inconsistent heatmap aggregates");
  rejects({ ...payload, selected_region_exposures: 4 }, "Inconsistent heatmap aggregates");
});

test("actions: semantic dimensions, buckets and locales", () => {
  const payload = base();
  const withActions = (actions: unknown[]) => ({ ...payload, actions });
  rejects(withActions([action({ target: "email" })]), "Invalid semantic aggregate");
  rejects(
    withActions([action({ event_name: "page_view", target: null })]),
    "Invalid semantic aggregate",
  );
  rejects(
    withActions([action({ event_name: "contact_link_open", target: null })]),
    "Invalid semantic aggregate",
  );
  rejects(withActions([action({ section: "home" })]), "Invalid semantic aggregate");
  rejects(withActions([action(), action()]), "Duplicate aggregate bucket");
  const parsed = parse(
    withActions([
      action(),
      action({ locale: "es" }),
      action({ target: "es" }),
      action({ event_name: "section_open", section: "work", target: "rampy" }),
      action({ event_name: "section_open", section: "work", target: "independent" }),
      action({ event_name: "company_link_open", section: "work", target: "rampy" }),
      action({ event_name: "navigation_click", section: "home", target: null }),
      action({ event_name: "navigation_click", section: "about", target: null }),
    ]),
  );
  assert.equal(parsed.actions.length, 8);
  assert.deepEqual(parsed.actions[1], {
    event: "cv_link_open",
    section: "cv",
    locale: "es",
    target: "en",
    count: 2,
  });
  assert.equal(parsed.actions[6]?.target, null);
});

test("each aggregate total is reconciled independently", () => {
  const payload = base();
  rejects(
    {
      ...payload,
      daily: [
        { day: "2026-10-17", count: 3 },
        { day: "2026-10-18", count: 2 },
      ],
    },
    "Inconsistent aggregate totals",
  );
  rejects(
    {
      ...payload,
      countries: [
        { country: "AR", count: 4 },
        { country: "unknown", count: 1 },
      ],
    },
    "Inconsistent aggregate totals",
  );
  const home = (over: Record<string, number>) =>
    payload.sections.map((row) => (row.section === "home" ? { ...row, ...over } : row));
  rejects({ ...payload, sections: home({ page_views: 5 }) }, "Inconsistent aggregate totals");
  rejects({ ...payload, sections: home({ public_clicks: 5 }) }, "Inconsistent aggregate totals");
  rejects(
    { ...payload, sections: home({ section_exposures: 6 }) },
    "Inconsistent aggregate totals",
  );
});

test("the combined observation volume is capped at 310000", () => {
  const payload = base();
  // views 4 + clicks 4 + one action of 2 leaves 310000 - 10 for the exposures.
  const withExposures = (exposures: number) => ({
    ...payload,
    totals: { ...payload.totals, section_exposures: exposures },
    sections: payload.sections.map((row) =>
      row.section === "home" ? { ...row, section_exposures: exposures } : row,
    ),
  });
  assert.equal(parse(withExposures(309990)).totals.exposures, 309990);
  rejects(withExposures(309991), "Inconsistent aggregate totals");
});

test("country collection maps both wire values", () => {
  const payload = base();
  assert.equal(parse(payload).countryCollection, "disabled");
  assert.equal(
    parse({ ...payload, country_collection: "trusted_proxy_header" }).countryCollection,
    "proxyHeader",
  );
});

test("the validated report keeps every aggregate in its own shape", () => {
  const parsed = parse(base());
  assert.deepEqual(parsed, {
    selection: defaultReportSelection,
    window: { start: "2026-10-01", end: "2026-11-01", partial: true },
    generatedAt: "2026-10-18T12:00:00Z",
    firstObservedAt: "2026-10-17T12:00:00Z",
    lastObservedAt: "2026-10-18T11:00:00Z",
    countryCollection: "disabled",
    totals: { views: 4, clicks: 4, exposures: 5 },
    days: [
      { day: "2026-10-17", views: 3 },
      { day: "2026-10-18", views: 1 },
    ],
    countries: [
      { country: "AR", views: 3 },
      { country: "unknown", views: 1 },
    ],
    sections: parsed.sections,
    regions: parsed.regions,
    cells: [{ x: 2, y: 3, count: 3 }],
    actions: [{ event: "cv_link_open", section: "cv", locale: "en", target: "en", count: 2 }],
    selectedRegionExposures: 5,
    suppressedClicks: 1,
  });
  assert.equal(parsed.sections.length, 8);
  assert.deepEqual(parsed.sections[0], { section: "home", views: 4, clicks: 4, exposures: 5 });
  assert.deepEqual(parsed.regions[0], { region: "site-header", clicks: 0, exposures: 0 });
});
