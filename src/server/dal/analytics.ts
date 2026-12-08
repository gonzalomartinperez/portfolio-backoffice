import "server-only";
import { type AnalyticsView, loadAnalyticsView } from "../analytics.ts";
import { authorize } from "./authorize.ts";

/** The `/analytics` view for the requested query parameters. */
export async function loadAnalytics(
  params: Record<string, string | string[] | undefined>,
): Promise<AnalyticsView> {
  await authorize("analytics:read");
  return loadAnalyticsView(params);
}
