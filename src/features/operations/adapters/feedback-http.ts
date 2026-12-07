import { readBoundedJson } from "../../../shared/http/bounded-json.ts";
import { serviceEndpoint } from "../../../shared/http/service-endpoint.ts";
import type { FeedbackReadPort } from "../application/read-feedback.ts";
import { parseFeedback } from "./feedback-validate.ts";

type FeedbackRead = Awaited<ReturnType<FeedbackReadPort["read"]>>;

async function fetchFeedback(
  request: typeof fetch,
  url: URL,
  token: string,
): Promise<FeedbackRead> {
  try {
    const response = await request(url, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
      await response.body?.cancel();
      return { kind: "unavailable" };
    }
    return {
      kind: "available",
      snapshot: parseFeedback(await readBoundedJson(response, 4096)),
    };
  } catch {
    return { kind: "unavailable" };
  }
}

export function createFeedbackHttp({
  enabled,
  origin,
  token,
  request = fetch,
}: {
  enabled: boolean;
  origin: string | undefined;
  token: string | undefined;
  request?: typeof fetch;
}): FeedbackReadPort {
  return {
    async read() {
      if (!enabled) return { kind: "disabled" };
      if (!origin || !token) return { kind: "unavailable" };
      const url = serviceEndpoint(origin, "/internal/ops/v1/feedback");
      return url ? fetchFeedback(request, url, token) : { kind: "unavailable" };
    },
  };
}
