import "server-only";
import { createProductHttp } from "../features/analytics/adapters/http";
import { createProductReportHttp } from "../features/analytics/adapters/report-http";
import { readProductAnalytics } from "../features/analytics/application/read";
import { readProductReport } from "../features/analytics/application/read-report";
import type { ReportSelection } from "../features/analytics/domain/report";
import { createFeedbackHttp } from "../features/feedback/adapters/http";
import { getFeedback } from "../features/feedback/application/get-feedback";
import { validateGrafanaDestination } from "../features/operations/adapters/grafana-link";
import { createOperationsHttp } from "../features/operations/adapters/http";
import { readOperations } from "../features/operations/application/read";
import { type Env, environment } from "./env.ts";

// Composition root for the operations, feedback and analytics use cases: the only place that builds their
// adapters from typed configuration. Authentication is composed separately in `auth/session.ts`. Pages and loaders call these functions and never construct an adapter. The
// container is built per call because configuration is read at request time; the adapters are
// stateless HTTP clients, so there is nothing worth caching. The authentication runtime owns a
// connection pool and stays memoized in `auth/session.ts`.
export function createContainer(env: Env = environment()) {
  const { operations } = env;
  const upstream = { origin: operations.apiOrigin, token: operations.readToken };
  return {
    operations: {
      read: () => readOperations(createOperationsHttp(upstream)),
      grafanaDestination: () => validateGrafanaDestination(operations.grafanaUrl),
    },
    feedback: {
      read: () =>
        getFeedback(
          createFeedbackHttp({ enabled: operations.feedbackOverviewEnabled, ...upstream }),
        ),
    },
    analytics: {
      read: () =>
        readProductAnalytics(
          createProductHttp({ enabled: operations.productAnalyticsEnabled, ...upstream }),
        ),
      readReport: (selection: ReportSelection) =>
        readProductReport(
          createProductReportHttp({ enabled: operations.productAnalyticsEnabled, ...upstream }),
          selection,
        ),
    },
  };
}
