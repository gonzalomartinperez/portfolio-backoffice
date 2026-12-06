import assert from "node:assert/strict";
import { afterEach, test, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { createContainer } from "../../src/server/container.ts";
import { readEnv } from "../../src/server/env.ts";

afterEach(() => vi.unstubAllGlobals());

const closed = readEnv({
  OPERATIONS_API_ORIGIN: "http://api.example.test:8000",
  OPERATIONS_READ_TOKEN: "synthetic-token",
});

test("feedback and product reads stay disabled unless their own flag is on", async () => {
  const fetchSpy = vi.fn(async () => Response.json({}));
  vi.stubGlobal("fetch", fetchSpy);
  const container = createContainer(closed);
  assert.equal((await container.operations.readFeedback()).kind, "disabled");
  assert.equal((await container.analytics.read()).kind, "disabled");
  assert.equal(fetchSpy.mock.calls.length, 0);
  const feedbackOnly = createContainer(
    readEnv({
      OPERATIONS_API_ORIGIN: "http://api.example.test:8000",
      OPERATIONS_READ_TOKEN: "synthetic-token",
      FEEDBACK_OVERVIEW_ENABLED: "true",
    }),
  );
  assert.equal((await feedbackOnly.analytics.read()).kind, "disabled");
  assert.equal(fetchSpy.mock.calls.length, 0);
});

test("the upstream origin and bearer token reach the adapters", async () => {
  const seen: Array<{ url: string; authorization: string | null }> = [];
  vi.stubGlobal("fetch", async (target: URL | RequestInfo, init?: RequestInit) => {
    seen.push({
      url: String(target),
      authorization: new Headers(init?.headers).get("authorization"),
    });
    return Response.json({});
  });
  await createContainer(closed).operations.read();
  assert.equal(seen.length, 1);
  assert.ok(seen[0]?.url.startsWith("http://api.example.test:8000/"));
  assert.equal(seen[0]?.authorization, "Bearer synthetic-token");
});

test("the Grafana destination comes from the typed settings", () => {
  assert.equal(createContainer(readEnv({})).operations.grafanaDestination(), null);
});
