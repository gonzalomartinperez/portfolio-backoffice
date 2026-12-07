import "server-only";
import type { Access } from "../../features/auth/domain/access.ts";
import { allows } from "../../features/auth/domain/permissions.ts";
import { loadProductAnalytics } from "../analytics.ts";
import { loadFeedback, loadGrafanaDestination, loadOperations } from "../operations.ts";
import { authorize } from "./authorize.ts";

/** The operations overview: the snapshot and the Grafana link, for any member. */
export async function loadOverview() {
  await authorize("operations:read");
  return { operations: await loadOperations(), grafanaUrl: loadGrafanaDestination() };
}

/**
 * The snapshot for a caller that already holds a verified {@link Access} (the JSON route, which
 * answers with status codes instead of redirects). It rechecks the permission, so a caller cannot
 * pass an access that was verified for something else.
 */
export function loadOperationsFor(access: Access) {
  if (!allows(access.role, "operations:read")) throw new Error("Forbidden");
  return loadOperations();
}

/** The overview's product section, streamed apart from the snapshot. */
export async function loadOverviewProduct() {
  await authorize("analytics:read");
  return loadProductAnalytics();
}

/** The overview's assistant-feedback section, streamed apart from the snapshot. */
export async function loadOverviewFeedback() {
  await authorize("operations:read");
  return loadFeedback();
}
