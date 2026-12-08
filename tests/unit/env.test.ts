import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { authConfiguration, environment, readEnv } from "../../src/server/env.ts";

const authEnv = {
  BACKOFFICE_ORIGIN: "https://backoffice.example.test",
  BACKOFFICE_DATABASE_URL: "postgres://user:secret-db@db.example.test:5432/app",
  BETTER_AUTH_SECRET: "x".repeat(32),
  BACKOFFICE_OWNER_EMAIL: "Owner@Example.com",
  GOOGLE_CLIENT_ID: "google-id",
  GOOGLE_CLIENT_SECRET: "google-secret",
  GITHUB_CLIENT_ID: "github-id",
  GITHUB_CLIENT_SECRET: "github-secret",
};

test("an empty environment yields the documented defaults", () => {
  assert.deepEqual(readEnv({}), {
    nodeEnv: undefined,
    logLevel: undefined,
    build: { version: "unknown", revision: "unknown" },
    kitEnabled: false,
    operations: {
      apiOrigin: undefined,
      readToken: undefined,
      grafanaUrl: undefined,
      fixtureMode: false,
      productAnalyticsEnabled: false,
      feedbackOverviewEnabled: false,
    },
  });
});

test("build metadata falls back to unknown for unset and empty values", () => {
  assert.deepEqual(readEnv({ APP_VERSION: "", APP_REVISION: "" }).build, {
    version: "unknown",
    revision: "unknown",
  });
  assert.deepEqual(readEnv({ APP_VERSION: "1.2.3", APP_REVISION: "abc123" }).build, {
    version: "1.2.3",
    revision: "abc123",
  });
});

test("feature flags are on only for the exact documented values", () => {
  for (const value of ["TRUE", "1", "yes", " true", ""]) {
    const { operations } = readEnv({
      PRODUCT_ANALYTICS_ENABLED: value,
      FEEDBACK_OVERVIEW_ENABLED: value,
      OPERATIONS_SOURCE_MODE: value,
    });
    assert.equal(operations.productAnalyticsEnabled, false, value);
    assert.equal(operations.feedbackOverviewEnabled, false, value);
    assert.equal(operations.fixtureMode, false, value);
  }
  const on = readEnv({
    PRODUCT_ANALYTICS_ENABLED: "true",
    FEEDBACK_OVERVIEW_ENABLED: "true",
    OPERATIONS_SOURCE_MODE: "fixture",
  }).operations;
  assert.equal(on.productAnalyticsEnabled, true);
  assert.equal(on.feedbackOverviewEnabled, true);
  assert.equal(on.fixtureMode, true);
});

test("upstream settings pass through untouched for the adapters to validate", () => {
  const { operations } = readEnv({
    OPERATIONS_API_ORIGIN: "https://api.example.test",
    OPERATIONS_READ_TOKEN: "token-value",
    OPERATIONS_GRAFANA_URL: "https://grafana.example.test/d/x",
  });
  assert.equal(operations.apiOrigin, "https://api.example.test");
  assert.equal(operations.readToken, "token-value");
  assert.equal(operations.grafanaUrl, "https://grafana.example.test/d/x");
});

test("the kit guard needs development or the exact fixture value", () => {
  assert.equal(readEnv({ NODE_ENV: "development" }).kitEnabled, true);
  assert.equal(readEnv({ BACKOFFICE_KIT: "enabled" }).kitEnabled, true);
  assert.equal(readEnv({ BACKOFFICE_KIT: "true", NODE_ENV: "production" }).kitEnabled, false);
});

test("authentication configuration stays lazy and its errors never carry values", () => {
  assert.doesNotThrow(() => readEnv({}));
  assert.equal(authConfiguration(authEnv).ownerEmail, "owner@example.com");
  const sentinel = "sentinel-secret-value";
  for (const [name, bad] of [
    ["BACKOFFICE_ORIGIN", `not a url ${sentinel}`],
    ["BACKOFFICE_DATABASE_URL", `not a url ${sentinel}`],
    ["BETTER_AUTH_SECRET", sentinel],
    ["BACKOFFICE_OWNER_EMAIL", sentinel],
    ["GOOGLE_CLIENT_ID", ""],
  ] as const) {
    let message = "";
    try {
      authConfiguration({ ...authEnv, [name]: bad });
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    assert.notEqual(message, "", name);
    assert.ok(!message.includes(sentinel), name);
  }
  assert.throws(() => authConfiguration({}), /BACKOFFICE_ORIGIN/);
});

test("the process environment is read on every call, never captured", () => {
  vi.stubEnv("APP_VERSION", "1.0.0");
  assert.equal(environment().build.version, "1.0.0");
  vi.stubEnv("APP_VERSION", "2.0.0");
  assert.equal(environment().build.version, "2.0.0");
  for (const [name, value] of Object.entries(authEnv)) vi.stubEnv(name, value);
  assert.equal(authConfiguration().origin, "https://backoffice.example.test");
  vi.stubEnv("GITHUB_CLIENT_ID", "");
  assert.throws(() => authConfiguration(), /GITHUB_CLIENT_ID/);
});
