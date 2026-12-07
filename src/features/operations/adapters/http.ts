import { readBoundedJson } from "../../../shared/http/bounded-json.ts";
import { serviceEndpoint } from "../../../shared/http/service-endpoint.ts";
import type { OperationsPort } from "../application/read.ts";
import type { OperationalRead } from "../domain/models.ts";
import { parseOperationalSnapshot } from "./validate.ts";

function failureReason(status: number): "authorization" | "contract" | "transport" {
  if (status === 401 || status === 403) return "authorization";
  return status === 404 ? "contract" : "transport";
}

async function fetchStatus(
  request: typeof fetch,
  target: URL,
  token: string,
  checkedAt: string,
): Promise<OperationalRead> {
  try {
    const response = await request(target, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
      await response.body?.cancel();
      return { kind: "unavailable", reason: failureReason(response.status), checkedAt };
    }
    try {
      return {
        kind: "available",
        snapshot: parseOperationalSnapshot(await readBoundedJson(response)),
        checkedAt,
      };
    } catch {
      return { kind: "unavailable", reason: "contract", checkedAt };
    }
  } catch {
    return { kind: "unavailable", reason: "transport", checkedAt };
  }
}

export function createOperationsHttp({
  origin,
  token,
  request = fetch,
  now = () => new Date().toISOString(),
}: {
  origin: string | undefined;
  token: string | undefined;
  request?: typeof fetch;
  now?: () => string;
}): OperationsPort {
  return {
    async read(): Promise<OperationalRead> {
      const checkedAt = now();
      if (!origin || !token) return { kind: "unconfigured", checkedAt };
      const target = serviceEndpoint(origin, "/internal/ops/v1/status");
      if (!target) return { kind: "unavailable", reason: "contract", checkedAt };
      return fetchStatus(request, target, token, checkedAt);
    },
  };
}
