import assert from "node:assert/strict";
import { beforeEach, test, vi } from "vitest";
import { allows, PERMISSIONS } from "../../src/features/auth/domain/permissions.ts";
import { operationalPayload } from "../fixtures/operations.ts";
import {
  authEnv,
  authState,
  type Principal,
  principals,
  resetAuthState,
} from "../security/auth-harness.ts";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ get: () => undefined }),
}));
vi.mock("../../src/server/auth/runtime.ts", async () => {
  const harness = await import("../security/auth-harness.ts");
  return { createAuthRuntime: () => harness.fakeAuthRuntime() };
});

beforeEach(() => {
  for (const [name, value] of Object.entries(authEnv)) vi.stubEnv(name, value);
  vi.stubEnv("OPERATIONS_API_ORIGIN", "http://api-private:8000");
  vi.stubEnv("OPERATIONS_READ_TOKEN", "fixture-read-token");
  vi.stubGlobal("fetch", async () => Response.json(operationalPayload));
});

const redirectTarget = async (call: () => Promise<unknown>): Promise<string | "allowed"> => {
  try {
    await call();
    return "allowed";
  } catch (error) {
    const [, , location] = String((error as { digest?: unknown }).digest ?? "").split(";");
    if (!location) throw error;
    return location;
  }
};

test("the permission lattice: viewers read operations and analytics, only the owner touches access", () => {
  assert.deepEqual(
    PERMISSIONS.filter((permission) => allows("viewer", permission)),
    ["operations:read", "analytics:read"],
  );
  assert.deepEqual(
    PERMISSIONS.filter((permission) => allows("owner", permission)),
    [...PERMISSIONS],
  );
});

test("authorize sends anonymous, unverified, revoked and unavailable principals to sign-in", async () => {
  const { authorize } = await import("../../src/server/dal/authorize.ts");
  for (const principal of ["anonymous", "unverified", "revoked"] as Principal[]) {
    resetAuthState(principal);
    assert.equal(await redirectTarget(() => authorize("operations:read")), "/sign-in", principal);
  }
  resetAuthState("unavailable");
  assert.equal(
    await redirectTarget(() => authorize("operations:read")),
    "/sign-in?error=unavailable",
  );
});

test("check returns a decision for every principal and never redirects", async () => {
  const { check } = await import("../../src/server/dal/authorize.ts");
  const expectations: Record<Principal, unknown> = {
    anonymous: { ok: false, reason: "unauthenticated" },
    unverified: { ok: false, reason: "unauthenticated" },
    revoked: { ok: false, reason: "unauthenticated" },
    unavailable: { ok: false, reason: "unavailable" },
    viewer: { ok: true },
    owner: { ok: true },
  };
  for (const principal of principals) {
    resetAuthState(principal);
    const decision = await check("operations:read");
    assert.equal(decision.ok, (expectations[principal] as { ok: boolean }).ok, principal);
    if (!decision.ok) assert.deepEqual(decision, expectations[principal], principal);
  }
  resetAuthState("viewer");
  assert.deepEqual(await check("access:manage"), { ok: false, reason: "forbidden" });
});

test("loadOperationsFor refuses an access without the permission", async () => {
  const { loadOperationsFor } = await import("../../src/server/dal/overview.ts");
  const viewer = { user: { id: "u", name: "n", email: "e@example.test" }, role: "viewer" } as const;
  assert.equal((await loadOperationsFor(viewer)).kind, "available");
  assert.equal((await loadOperationsFor({ ...viewer, role: "owner" })).kind, "available");
  // The lattice has no role without `operations:read`, so deny through a test lattice and check
  // that the recheck throws Forbidden before anything is loaded.
  vi.resetModules();
  vi.doMock("../../src/features/auth/domain/permissions.ts", () => ({ allows: () => false }));
  const fetchSpy = vi.fn(async () => Response.json(operationalPayload));
  vi.stubGlobal("fetch", fetchSpy);
  try {
    const denied = await import("../../src/server/dal/overview.ts");
    assert.throws(() => denied.loadOperationsFor(viewer), /Forbidden/);
    assert.equal(fetchSpy.mock.calls.length, 0);
  } finally {
    vi.doUnmock("../../src/features/auth/domain/permissions.ts");
    vi.resetModules();
  }
});

test("authorize checks the permission, not just the session", async () => {
  const { authorize } = await import("../../src/server/dal/authorize.ts");
  resetAuthState("viewer");
  assert.equal(await redirectTarget(() => authorize("operations:read")), "allowed");
  assert.equal(await redirectTarget(() => authorize("access:manage")), "/");
  assert.equal(await redirectTarget(() => authorize("access:read")), "/");
  resetAuthState("owner");
  for (const permission of PERMISSIONS)
    assert.equal(await redirectTarget(() => authorize(permission)), "allowed", permission);
});

test("every loader authorizes before it reads: no principal without access reaches the upstream", async () => {
  const fetchSpy = vi.fn(async () => Response.json(operationalPayload));
  vi.stubGlobal("fetch", fetchSpy);
  const overview = await import("../../src/server/dal/overview.ts");
  const analytics = await import("../../src/server/dal/analytics.ts");
  const feedback = await import("../../src/server/dal/feedback.ts");
  const access = await import("../../src/server/dal/access.ts");
  const loaders = {
    loadOverview: overview.loadOverview,
    loadOverviewProduct: overview.loadOverviewProduct,
    loadFeedback: feedback.loadFeedback,
    loadAnalytics: () => analytics.loadAnalytics({}),
    listAccess: access.listAccess,
  };
  for (const [name, load] of Object.entries(loaders))
    for (const principal of principals.filter((p) => p !== "viewer" && p !== "owner")) {
      resetAuthState(principal);
      assert.match(await redirectTarget(load), /^\/sign-in/, `${name} as ${principal}`);
    }
  assert.equal(fetchSpy.mock.calls.length, 0);
  resetAuthState("viewer");
  assert.equal(await redirectTarget(access.listAccess), "/");
  assert.equal(await redirectTarget(overview.loadOverview), "allowed");
  assert.equal(authState.sessionArgs.length > 0, true);
});

test("listAccess returns the listing to the owner and degrades to unavailable on a store error", async () => {
  const { listAccess } = await import("../../src/server/dal/access.ts");
  resetAuthState("owner");
  const listing = await listAccess();
  assert.equal(listing.kind, "available");
  resetAuthState("owner");
  authState.poolError = new Error("connection refused");
  assert.deepEqual(await listAccess(), { kind: "unavailable" });
});
