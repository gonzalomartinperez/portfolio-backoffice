import { sections } from "../domain/models.ts";
import {
  defaultReportSelection,
  eventLocales,
  firstRegion,
  type ReportSelection,
  regionsFor,
  reportPeriods,
  reportViewports,
} from "../domain/report.ts";

type Params = Record<string, string | string[] | undefined>;

/** An absent parameter takes the default; a present one must be a known value. */
function choose<T extends string>(
  raw: string | string[] | undefined,
  fallback: T,
  values: readonly T[],
): T | undefined {
  return raw === undefined ? fallback : values.find((value) => value === raw);
}

function chooseOffset(raw: string | string[] | undefined): 0 | 1 | 2 | null {
  if (raw === undefined || raw === "0") return 0;
  if (raw === "1") return 1;
  return raw === "2" ? 2 : null;
}

export function reportSelection(params: Params): ReportSelection | null {
  const period = choose(params.period, defaultReportSelection.period, reportPeriods);
  const section = choose(params.section, defaultReportSelection.section, sections);
  const viewport = choose(params.viewport, defaultReportSelection.viewport, reportViewports);
  const eventLocale = choose(params.eventLocale, defaultReportSelection.eventLocale, eventLocales);
  const offset = chooseOffset(params.offset);
  if (!period || !section || !viewport || !eventLocale || offset === null) return null;
  const region = choose(params.region, firstRegion(section), regionsFor(section));
  return region ? { period, section, viewport, eventLocale, offset, region } : null;
}
