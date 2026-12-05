import "server-only";
import { environment } from "./env.ts";

export const SCHEMA_VERSION = "002-audit";

export function buildInfo() {
  return environment().build;
}
