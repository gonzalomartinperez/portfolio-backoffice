import assert from "node:assert/strict";
import { afterEach, test, vi } from "vitest";

vi.mock("server-only", () => ({}));

afterEach(() => vi.unstubAllEnvs());

test("the auth route answers 503 and no-store when the auth configuration is missing", async () => {
  vi.stubEnv("BETTER_AUTH_SECRET", "");
  vi.stubEnv("BACKOFFICE_ORIGIN", "");
  const { handleAuthRequest } = await import("../../src/server/auth/handler.ts");
  const response = await handleAuthRequest(new Request("http://localhost/api/auth/session"));
  assert.equal(response.status, 503);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await response.json(), { error: "Authentication is temporarily unavailable." });
});

test("the Grafana destination is read from the environment on every call", async () => {
  const { loadGrafanaDestination } = await import("../../src/server/operations.ts");
  vi.stubEnv("OPERATIONS_GRAFANA_URL", "");
  assert.equal(loadGrafanaDestination(), null);
  vi.stubEnv("OPERATIONS_GRAFANA_URL", "https://grafana.example.test/d/abc/ops");
  assert.equal(loadGrafanaDestination(), "https://grafana.example.test/d/abc/ops");
});
