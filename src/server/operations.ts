import "server-only";
import { createFeedbackHttp } from "../features/operations/adapters/feedback-http";
import { validateGrafanaDestination } from "../features/operations/adapters/grafana-link";
import { createOperationsHttp } from "../features/operations/adapters/http";
import { readOperations } from "../features/operations/application/read";
import { readFeedback } from "../features/operations/application/read-feedback";
import { environment } from "./env.ts";
export function loadGrafanaDestination() {
  return validateGrafanaDestination(environment().operations.grafanaUrl);
}
export function loadOperations() {
  const { operations } = environment();
  return readOperations(
    createOperationsHttp({
      origin: operations.apiOrigin,
      token: operations.readToken,
    }),
  );
}

export function loadFeedback() {
  const { operations } = environment();
  return readFeedback(
    createFeedbackHttp({
      enabled: operations.feedbackOverviewEnabled,
      origin: operations.apiOrigin,
      token: operations.readToken,
    }),
  );
}
