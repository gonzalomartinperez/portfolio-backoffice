import "server-only";
import { createContainer } from "./container.ts";

export function loadGrafanaDestination() {
  return createContainer().operations.grafanaDestination();
}
export function loadOperations() {
  return createContainer().operations.read();
}
export function loadFeedback() {
  return createContainer().operations.readFeedback();
}
