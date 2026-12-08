import schema from "../../../../contracts/assistant-api/product-analytics-v2.schema.json" with {
  type: "json",
};
import type { components } from "../../../../contracts/assistant-api/product-analytics-v2.types";
import { compileContract } from "../../../shared/http/contract-validator.ts";
import { sections, validSemanticDimensions } from "../domain/models.ts";
import { type ProductReport, type ReportSelection, regionsFor } from "../domain/report.ts";
import { calendarWindow } from "./calendar.ts";
import { day, timestamp, unique } from "./report-values.ts";

type Wire = components["schemas"]["ProductReportSnapshot"];

// Structure, closed objects, enums, bounds and the fixed header values come from the committed
// schema. `date` and `date-time` formats are checked by `day` and `timestamp` below, which also
// reject impossible calendar dates and clock values.
const conforms = compileContract(schema, {
  requireAll: true,
  deferFormats: ["date", "date-time"],
});

function fail(message: string): never {
  throw new Error(message);
}

function sameSelection(wire: Wire["selection"], expected: ReportSelection): boolean {
  return (
    wire.period === expected.period &&
    wire.offset === expected.offset &&
    wire.section === expected.section &&
    wire.region_id === expected.region &&
    wire.viewport === expected.viewport &&
    wire.locale === expected.eventLocale
  );
}

function checkWindow(root: Wire, selection: ReportSelection, generatedAt: string) {
  const start = day(root.window.start);
  const end = day(root.window.end);
  if (start >= end || (Date.parse(end) - Date.parse(start)) / 86400000 > 31)
    fail("Invalid calendar window");
  const firstObservedAt = timestamp(root.first_observed_at);
  const lastObservedAt = timestamp(root.last_observed_at);
  if (
    (firstObservedAt === null) !== (lastObservedAt === null) ||
    (firstObservedAt &&
      lastObservedAt &&
      (Date.parse(firstObservedAt) > Date.parse(lastObservedAt) ||
        Date.parse(lastObservedAt) > Date.parse(generatedAt)))
  )
    fail("Invalid observation timeline");
  const calendar = calendarWindow(generatedAt, selection.period, selection.offset);
  if (start !== calendar.start || end !== calendar.end || root.window.partial !== calendar.partial)
    fail("Unexpected calendar window");
  return { start, end, firstObservedAt, lastObservedAt };
}

function checkTotals(parts: {
  totals: ProductReport["totals"];
  days: ProductReport["days"];
  countries: ProductReport["countries"];
  sections: ProductReport["sections"];
  actions: ProductReport["actions"];
}) {
  const { totals, days, countries, actions } = parts;
  const sum = <T>(rows: T[], pick: (row: T) => number) =>
    rows.reduce((total, row) => total + pick(row), 0);
  if (
    sum(days, (row) => row.views) !== totals.views ||
    sum(countries, (row) => row.views) !== totals.views ||
    sum(parts.sections, (row) => row.views) !== totals.views ||
    sum(parts.sections, (row) => row.clicks) !== totals.clicks ||
    sum(parts.sections, (row) => row.exposures) !== totals.exposures ||
    totals.views + totals.clicks + totals.exposures + sum(actions, (row) => row.count) > 310000
  )
    fail("Inconsistent aggregate totals");
}

function readSelection(root: Wire, expected: ReportSelection): ReportSelection {
  const selection: ReportSelection = {
    period: root.selection.period,
    offset: root.selection.offset as 0 | 1 | 2,
    section: root.selection.section,
    region: root.selection.region_id as ReportSelection["region"],
    viewport: root.selection.viewport,
    eventLocale: root.selection.locale,
  };
  if (!regionsFor(selection.section).includes(selection.region))
    fail("Invalid aggregate dimension");
  if (!sameSelection(root.selection, expected)) fail("Unexpected aggregate selection");
  return selection;
}

function readDays(root: Wire, start: string, end: string, observedDay: string) {
  return unique(
    root.daily.map((row) => {
      const date = day(row.day);
      if (date < start || date >= end || date > observedDay) fail("Date outside aggregate window");
      return { day: date, views: row.count };
    }),
    (row) => row.day,
  );
}

function readCountries(root: Wire) {
  return unique(
    root.countries.map((row) => {
      if (row.country !== "unknown" && row.country !== "withheld" && row.count < 3)
        fail("Unsuppressed country bucket");
      return { country: row.country, views: row.count };
    }),
    (row) => row.country,
  );
}

function readSections(root: Wire) {
  const counts = unique(
    root.sections.map((row) => ({
      section: row.section,
      views: row.page_views,
      clicks: row.public_clicks,
      exposures: row.section_exposures,
    })),
    (row) => row.section,
  );
  if (counts.length !== sections.length) fail("Incomplete section aggregates");
  return counts;
}

function readRegions(root: Wire, section: ReportSelection["section"]) {
  const allowedRegions = regionsFor(section);
  const regions = unique(
    root.regions.map((row) => {
      const region = allowedRegions.find((candidate) => candidate === row.region_id);
      if (!region) fail("Invalid aggregate dimension");
      return { region, clicks: row.public_clicks, exposures: row.section_exposures };
    }),
    (row) => row.region,
  );
  if (regions.length !== allowedRegions.length) fail("Incomplete region aggregates");
  return regions;
}

function readActions(root: Wire) {
  return unique(
    root.actions.map((row) => {
      if (
        row.event_name === "page_view" ||
        !validSemanticDimensions(row.event_name, row.section, row.target ?? "")
      )
        fail("Invalid semantic aggregate");
      return {
        event: row.event_name,
        section: row.section,
        locale: row.locale,
        target: row.target,
        count: row.count,
      };
    }),
    (row) => [row.event, row.section, row.locale, row.target].join("|"),
  );
}

function checkHeatmap(
  root: Wire,
  selection: ReportSelection,
  regions: ProductReport["regions"],
  cells: ProductReport["cells"],
) {
  const selectedRegion = regions.find((row) => row.region === selection.region);
  if (
    !selectedRegion ||
    selectedRegion.exposures !== root.selected_region_exposures ||
    selectedRegion.clicks !==
      root.suppressed_cell_clicks + cells.reduce((sum, row) => sum + row.count, 0)
  )
    fail("Inconsistent heatmap aggregates");
}

export function parseProductReport(value: unknown, expected: ReportSelection): ProductReport {
  // Ajv checks own keys only (`ownProperties`); this root guard also rejects non-plain objects
  // (Map, class instances), since JSON bodies are plain objects.
  const proto = typeof value === "object" && value !== null ? Object.getPrototypeOf(value) : 0;
  if ((proto !== Object.prototype && proto !== null) || !conforms(value))
    fail("Invalid aggregate payload");
  const root = value as Wire;
  const selection = readSelection(root, expected);
  const generatedAt = timestamp(root.generated_at) ?? fail("Invalid observation timeline");
  const { start, end, firstObservedAt, lastObservedAt } = checkWindow(root, selection, generatedAt);
  const observedDay = new Date(generatedAt).toISOString().slice(0, 10);
  const totals = {
    views: root.totals.page_views,
    clicks: root.totals.public_clicks,
    exposures: root.totals.section_exposures,
  };
  const days = readDays(root, start, end, observedDay);
  const countries = readCountries(root);
  const sectionCounts = readSections(root);
  const regions = readRegions(root, selection.section);
  const cells = unique(
    root.cells.map((row) => ({ x: row.x, y: row.y, count: row.count })),
    (row) => `${row.x}|${row.y}`,
  );
  const actions = readActions(root);
  checkHeatmap(root, selection, regions, cells);
  checkTotals({ totals, days, countries, sections: sectionCounts, actions });
  return {
    selection,
    window: { start, end, partial: root.window.partial },
    generatedAt,
    firstObservedAt,
    lastObservedAt,
    countryCollection: root.country_collection === "disabled" ? "disabled" : "proxyHeader",
    totals,
    days,
    countries,
    sections: sectionCounts,
    regions,
    cells,
    actions,
    selectedRegionExposures: root.selected_region_exposures,
    suppressedClicks: root.suppressed_cell_clicks,
  };
}
