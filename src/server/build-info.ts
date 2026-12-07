import "server-only";
import { environment } from "./env.ts";

export const SCHEMA_VERSION = "0002_audit";

export function buildInfo() {
  return environment().build;
}
