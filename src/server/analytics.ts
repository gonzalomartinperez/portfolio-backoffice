import "server-only";
import type { ProductRead } from "../features/analytics/domain/models";
import type { ProductReportRead, ReportSelection } from "../features/analytics/domain/report";
import { reportSelection } from "../features/analytics/presentation/selection";
import { createContainer } from "./container.ts";

export function loadProductAnalytics() {
  return createContainer().analytics.read();
}
export function loadProductReport(selection: ReportSelection) {
  return createContainer().analytics.readReport(selection);
}

export type AnalyticsView =
  | { kind: "invalid" }
  | { kind: "legacy"; result: ProductRead }
  | { kind: "calendar"; selection: ReportSelection; result: ProductReportRead };

export async function loadAnalyticsView(
  params: Record<string, string | string[] | undefined>,
): Promise<AnalyticsView> {
  if (params.view === "legacy") return { kind: "legacy", result: await loadProductAnalytics() };
  if (params.view !== undefined && params.view !== "calendar") return { kind: "invalid" };
  const selection = reportSelection(params);
  if (!selection) return { kind: "invalid" };
  return {
    kind: "calendar",
    selection,
    result: await loadProductReport(selection),
  };
}
