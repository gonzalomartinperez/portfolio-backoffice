import "server-only";
import { loadFeedback as readFeedback } from "../feedback.ts";
import { authorize } from "./authorize.ts";

/** The assistant-feedback summary for the overview, streamed apart from the snapshot. */
export async function loadFeedback() {
  await authorize("operations:read");
  return readFeedback();
}
