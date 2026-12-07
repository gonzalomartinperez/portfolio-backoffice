import "server-only";
import { createContainer } from "./container.ts";

export function loadFeedback() {
  return createContainer().feedback.read();
}
