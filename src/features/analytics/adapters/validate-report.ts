import schema from "../../../../contracts/assistant-api/product-analytics-v2.schema.json" with {
  type: "json",
};
import type { components } from "../../../../contracts/assistant-api/product-analytics-v2.types";
import { eventNames, productTargets, sections, validSemanticDimensions } from "../domain/models.ts";
import {
  eventLocales,
  type ProductReport,
  type ReportSelection,
  regionsFor,
  reportPeriods,
  reportViewports,
} from "../domain/report.ts";
import { calendarWindow } from "./calendar.ts";
import { day, integer, member, object, rows, timestamp, unique } from "./report-values.ts";

type WireCountry = components["schemas"]["ReportCountry"]["country"];
function knownCountry(value: unknown): value is WireCountry {
  return (
    typeof value === "string" &&
    schema.$defs.ReportCountry.properties.country.enum.some((country) => country === value)
  );
}
function counts(value: unknown) {
  const row = object(value, ["page_views", "public_clicks", "section_exposures"]);
  return {
    views: integer(row.page_views),
    clicks: integer(row.public_clicks),
    exposures: integer(row.section_exposures),
  };
}
type Root = ReturnType<typeof object>;
type Counts = ReturnType<typeof counts>;
type Window = { start: string; end: string; partial: boolean };
const sum = <T>(items: readonly T[], pick: (item: T) => number) =>
  items.reduce((total, item) => total + pick(item), 0);

function parseContract(root: Root) {
  if (
    root.schema_version !== 2 ||
    root.project !== "portfolio" ||
    root.timezone !== "UTC" ||
    root.retention_days !== 93 ||
    root.grid_size !== 8 ||
    root.minimum_bucket !== 3 ||
    root.coverage !== "received_events_only" ||
    root.layout_revision !== "portfolio-v1"
  )
    throw new Error("Invalid aggregate contract");
}

function parseSelection(value: unknown, expected: ReportSelection): ReportSelection {
  const rawSelection = object(value, [
    "period",
    "offset",
    "section",
    "region_id",
    "viewport",
    "locale",
  ]);
  const section = member(sections, rawSelection.section);
  const offset = integer(rawSelection.offset, 0, 2);
  if (offset !== 0 && offset !== 1 && offset !== 2) throw new Error("Invalid calendar offset");
  const wireSelection: components["schemas"]["ReportSelection"] = {
    period: member(reportPeriods, rawSelection.period),
    offset,
    section,
    region_id: member(regionsFor(section), rawSelection.region_id),
    viewport: member(reportViewports, rawSelection.viewport),
    locale: member(eventLocales, rawSelection.locale),
  };
  const selection: ReportSelection = {
    period: wireSelection.period,
    offset,
    section,
    region: wireSelection.region_id,
    viewport: wireSelection.viewport,
    eventLocale: wireSelection.locale,
  };
  if (
    selection.period !== expected.period ||
    selection.offset !== expected.offset ||
    selection.section !== expected.section ||
    selection.region !== expected.region ||
    selection.viewport !== expected.viewport ||
    selection.eventLocale !== expected.eventLocale
  )
    throw new Error("Unexpected aggregate selection");
  return selection;
}

function parseWindow(value: unknown): Window {
  const rawWindow = object(value, ["start", "end", "partial"]);
  const start = day(rawWindow.start),
    end = day(rawWindow.end);
  if (
    start >= end ||
    (Date.parse(end) - Date.parse(start)) / 86400000 > 31 ||
    typeof rawWindow.partial !== "boolean"
  )
    throw new Error("Invalid calendar window");
  return { start, end, partial: rawWindow.partial };
}

function parseTimeline(root: Root) {
  const generatedAt = timestamp(root.generated_at);
  const firstObservedAt = timestamp(root.first_observed_at),
    lastObservedAt = timestamp(root.last_observed_at);
  if (
    !generatedAt ||
    (firstObservedAt === null) !== (lastObservedAt === null) ||
    (firstObservedAt &&
      lastObservedAt &&
      (Date.parse(firstObservedAt) > Date.parse(lastObservedAt) ||
        Date.parse(lastObservedAt) > Date.parse(generatedAt)))
  )
    throw new Error("Invalid observation timeline");
  return { generatedAt, firstObservedAt, lastObservedAt };
}

function parseDays(value: unknown, window: Window, observedDay: string) {
  return unique(
    rows(value, 31).map((item) => {
      const row = object(item, ["day", "count"]);
      const date = day(row.day);
      if (date < window.start || date >= window.end || date > observedDay)
        throw new Error("Date outside aggregate window");
      return { day: date, views: integer(row.count, 1, 10000) };
    }),
    (row) => row.day,
  );
}

function parseCountries(value: unknown) {
  return unique(
    rows(value, 251).map((item) => {
      const row = object(item, ["country", "count"]);
      if (!knownCountry(row.country)) throw new Error("Invalid country label");
      const views = integer(row.count, 1);
      if (row.country !== "unknown" && row.country !== "withheld" && views < 3)
        throw new Error("Unsuppressed country bucket");
      return { country: row.country, views };
    }),
    (row) => row.country,
  );
}

function parseSections(value: unknown) {
  const parsed = unique(
    rows(value, 8).map((item) => {
      const row = object(item, ["section", "page_views", "public_clicks", "section_exposures"]);
      return {
        section: member(sections, row.section),
        views: integer(row.page_views),
        clicks: integer(row.public_clicks),
        exposures: integer(row.section_exposures),
      };
    }),
    (row) => row.section,
  );
  if (parsed.length !== sections.length) throw new Error("Incomplete section aggregates");
  return parsed;
}

function parseRegions(value: unknown, section: ReportSelection["section"]) {
  const parsed = unique(
    rows(value, 7).map((item) => {
      const row = object(item, ["region_id", "public_clicks", "section_exposures"]);
      return {
        region: member(regionsFor(section), row.region_id),
        clicks: integer(row.public_clicks),
        exposures: integer(row.section_exposures),
      };
    }),
    (row) => row.region,
  );
  if (parsed.length !== regionsFor(section).length) throw new Error("Incomplete region aggregates");
  return parsed;
}

function parseCells(value: unknown) {
  return unique(
    rows(value, 64).map((item) => {
      const row = object(item, ["x", "y", "count"]);
      return {
        x: integer(row.x, 0, 7),
        y: integer(row.y, 0, 7),
        count: integer(row.count, 3),
      };
    }),
    (row) => `${row.x}|${row.y}`,
  );
}

function parseActions(value: unknown) {
  return unique(
    rows(value, 128).map((item) => {
      const row = object(item, ["event_name", "section", "locale", "target", "count"]);
      const event = member(eventNames, row.event_name),
        section = member(sections, row.section);
      const target = row.target === null ? null : member(productTargets, row.target);
      if (event === "page_view" || !validSemanticDimensions(event, section, target ?? ""))
        throw new Error("Invalid semantic aggregate");
      return {
        event,
        section,
        locale: member(["en", "es"], row.locale),
        target,
        count: integer(row.count, 1),
      };
    }),
    (row) => [row.event, row.section, row.locale, row.target].join("|"),
  );
}

function checkHeatmap(
  report: Pick<ProductReport, "regions" | "cells" | "selectedRegionExposures" | "suppressedClicks">,
  region: ReportSelection["region"],
) {
  const selectedRegion = report.regions.find((row) => row.region === region);
  if (
    !selectedRegion ||
    selectedRegion.exposures !== report.selectedRegionExposures ||
    selectedRegion.clicks !== report.suppressedClicks + sum(report.cells, (row) => row.count)
  )
    throw new Error("Inconsistent heatmap aggregates");
}

function checkTotals(
  report: Pick<ProductReport, "days" | "countries" | "sections" | "actions">,
  totals: Counts,
) {
  if (
    sum(report.days, (row) => row.views) !== totals.views ||
    sum(report.countries, (row) => row.views) !== totals.views ||
    sum(report.sections, (row) => row.views) !== totals.views ||
    sum(report.sections, (row) => row.clicks) !== totals.clicks ||
    sum(report.sections, (row) => row.exposures) !== totals.exposures ||
    totals.views + totals.clicks + totals.exposures + sum(report.actions, (row) => row.count) >
      310000
  )
    throw new Error("Inconsistent aggregate totals");
}

export function parseProductReport(value: unknown, expected: ReportSelection): ProductReport {
  const root = object(value, [
    "schema_version",
    "project",
    "timezone",
    "retention_days",
    "grid_size",
    "minimum_bucket",
    "coverage",
    "country_collection",
    "layout_revision",
    "selection",
    "window",
    "generated_at",
    "first_observed_at",
    "last_observed_at",
    "totals",
    "daily",
    "countries",
    "sections",
    "regions",
    "cells",
    "actions",
    "selected_region_exposures",
    "suppressed_cell_clicks",
  ]);
  parseContract(root);
  const selection = parseSelection(root.selection, expected);
  const window = parseWindow(root.window);
  const timeline = parseTimeline(root);
  const calendar = calendarWindow(timeline.generatedAt, selection.period, selection.offset);
  if (
    window.start !== calendar.start ||
    window.end !== calendar.end ||
    window.partial !== calendar.partial
  )
    throw new Error("Unexpected calendar window");
  const observedDay = new Date(timeline.generatedAt).toISOString().slice(0, 10);
  const totals = counts(root.totals);
  const days = parseDays(root.daily, window, observedDay);
  const countries = parseCountries(root.countries);
  const sectionCounts = parseSections(root.sections);
  const regions = parseRegions(root.regions, selection.section);
  const cells = parseCells(root.cells);
  const actions = parseActions(root.actions);
  const selectedRegionExposures = integer(root.selected_region_exposures),
    suppressedClicks = integer(root.suppressed_cell_clicks);
  checkHeatmap({ regions, cells, selectedRegionExposures, suppressedClicks }, selection.region);
  checkTotals({ days, countries, sections: sectionCounts, actions }, totals);
  return {
    selection,
    window,
    ...timeline,
    countryCollection:
      member(["disabled", "trusted_proxy_header"], root.country_collection) === "disabled"
        ? "disabled"
        : "proxyHeader",
    totals,
    days,
    countries,
    sections: sectionCounts,
    regions,
    cells,
    actions,
    selectedRegionExposures,
    suppressedClicks,
  };
}
