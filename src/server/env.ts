import { type AuthConfiguration, readAuthConfiguration } from "./auth/config.ts";

// The only module under src/ that reads `process.env` (guard G1, with the documented exception of
// src/proxy.ts). Values are parsed here and handed to adapters as typed fields. Nothing in this
// file formats a value into an error or a log line: failures name the variable, never its content.
export type EnvSource = Readonly<Record<string, string | undefined>>;

export interface Env {
  nodeEnv: string | undefined;
  logLevel: string | undefined;
  build: { version: string; revision: string };
  // `/__kit` gallery guard: development, or the test fixture sets BACKOFFICE_KIT=enabled.
  kitEnabled: boolean;
  operations: {
    apiOrigin: string | undefined;
    readToken: string | undefined;
    grafanaUrl: string | undefined;
    fixtureMode: boolean;
    productAnalyticsEnabled: boolean;
    feedbackOverviewEnabled: boolean;
  };
}

export function readEnv(source: EnvSource): Env {
  return {
    nodeEnv: source.NODE_ENV,
    logLevel: source.LOG_LEVEL,
    build: {
      version: source.APP_VERSION || "unknown",
      revision: source.APP_REVISION || "unknown",
    },
    kitEnabled: source.BACKOFFICE_KIT === "enabled" || source.NODE_ENV === "development",
    operations: {
      apiOrigin: source.OPERATIONS_API_ORIGIN,
      readToken: source.OPERATIONS_READ_TOKEN,
      grafanaUrl: source.OPERATIONS_GRAFANA_URL,
      fixtureMode: source.OPERATIONS_SOURCE_MODE === "fixture",
      productAnalyticsEnabled: source.PRODUCT_ANALYTICS_ENABLED === "true",
      feedbackOverviewEnabled: source.FEEDBACK_OVERVIEW_ENABLED === "true",
    },
  };
}

// Read at call time, never inlined at build time, so one image serves every environment.
export const processEnvironment = (): EnvSource => process.env;

export const environment = (): Env => readEnv(processEnvironment());

// Authentication stays lazy and throwing: a missing or invalid variable surfaces as the existing
// "unavailable" responses (sign-in redirect, 503 readiness) instead of crashing the process.
export function authConfiguration(source: EnvSource = processEnvironment()): AuthConfiguration {
  return readAuthConfiguration(source);
}
