import "server-only";
import { createProductHttp } from "../features/analytics/adapters/http";
import { createProductReportHttp } from "../features/analytics/adapters/report-http";
import { readProductAnalytics } from "../features/analytics/application/read";
import { readProductReport } from "../features/analytics/application/read-report";
import type { ProductRead } from "../features/analytics/domain/models";
import type { ProductReportRead, ReportSelection } from "../features/analytics/domain/report";
import { reportSelection } from "../features/analytics/presentation/selection";
import { environment } from "./env.ts";
export function loadProductAnalytics() {
  const { operations } = environment();
  return readProductAnalytics(
    createProductHttp({
      enabled: operations.productAnalyticsEnabled,
      origin: operations.apiOrigin,
      token: operations.readToken,
    }),
  );
}
export function loadProductReport(selection: ReportSelection) {
  const { operations } = environment();
  return readProductReport(
    createProductReportHttp({
      enabled: operations.productAnalyticsEnabled,
      origin: operations.apiOrigin,
      token: operations.readToken,
    }),
    selection,
  );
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
