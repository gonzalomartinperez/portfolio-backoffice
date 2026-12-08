import { check } from "../../../server/dal/authorize";
import { loadOperationsFor } from "../../../server/dal/overview";
export const dynamic = "force-dynamic";
export async function GET() {
  const decision = await check("operations:read");
  if (!decision.ok && decision.reason === "unavailable")
    return Response.json(
      { code: "unavailable" },
      {
        status: 503,
        headers: { "Cache-Control": "private, no-store", Vary: "Cookie" },
      },
    );
  if (!decision.ok)
    return Response.json(
      { code: decision.reason === "forbidden" ? "forbidden" : "unauthorized" },
      {
        status: decision.reason === "forbidden" ? 403 : 401,
        headers: { "Cache-Control": "private, no-store" },
      },
    );
  const result = await loadOperationsFor(decision.access);
  return Response.json(result, {
    status: result.kind === "available" ? 200 : 503,
    headers: { "Cache-Control": "private, no-store", Vary: "Cookie" },
  });
}
