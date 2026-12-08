import schema from "../../../../contracts/assistant-api/feedback.schema.json" with { type: "json" };
import { compileContract } from "../../../shared/http/contract-validator.ts";
import type { FeedbackSnapshot } from "../domain/feedback.ts";

const conforms = compileContract(schema, { requireAll: true });
const timestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|\+00:00)$/;

export function parseFeedback(value: unknown): FeedbackSnapshot {
  // Ajv reads inherited and non-enumerable properties; JSON bodies are always plain objects.
  const proto = typeof value === "object" && value !== null ? Object.getPrototypeOf(value) : 0;
  if ((proto !== Object.prototype && proto !== null) || !conforms(value))
    throw new Error("Invalid feedback");
  const { observed_at: observedAt, up, down } = value as FeedbackSnapshotWire;
  if (
    !timestamp.test(observedAt) ||
    !Number.isFinite(Date.parse(observedAt)) ||
    new Date(observedAt).toISOString().slice(0, 19) !== observedAt.slice(0, 19)
  )
    throw new Error("Invalid feedback values");
  return { observedAt, up, down };
}

type FeedbackSnapshotWire = { observed_at: string; up: number; down: number };
