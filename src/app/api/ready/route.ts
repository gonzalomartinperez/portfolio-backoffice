import { readiness } from "#server/auth/session.ts";
import { buildInfo, SCHEMA_VERSION } from "#server/build-info.ts";
import { requestLogger } from "#server/request-id.ts";

export async function GET() {
  const ready = await readiness();
  // One warn line per failed probe (the SLO's bad-event count); passing probes are not logged.
  if (!ready) (await requestLogger()).warn("readiness unavailable", { route: "/api/ready" });
  return Response.json(
    { status: ready ? "ready" : "unavailable", ...buildInfo(), schema_version: SCHEMA_VERSION },
    { status: ready ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
