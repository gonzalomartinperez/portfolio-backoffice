import schema from "../../../../contracts/assistant-api/operations.schema.json" with {
  type: "json",
};
import type { components } from "../../../../contracts/assistant-api/operations.types";
import { compileContract } from "../../../shared/http/contract-validator.ts";
import type { ExecutionTrace, OperationalSnapshot } from "../domain/models.ts";

export class OperationalPayloadError extends Error {
  constructor() {
    super("Invalid operational payload");
  }
}

type Wire = components["schemas"]["OperationalSnapshot"];

// Structure, closed objects, bounds, enums and patterns come from the committed schema; only
// semantics a JSON Schema cannot express stay below (timestamps, counter consistency).
const conforms = compileContract(schema, { requireAll: true });
const timestamp = /^\d{4}-\d{2}-\d{2}T[\d:.]+(?:Z|[+-]\d{2}:\d{2})$/;

function date(value: string): string {
  if (!timestamp.test(value) || !Number.isFinite(Date.parse(value)))
    throw new OperationalPayloadError();
  return value;
}

function trace(item: Wire["traces"][number]): ExecutionTrace {
  return {
    id: item.id,
    startedAt: date(item.started_at),
    outcome: item.outcome,
    durationMs: item.duration_ms,
    stages: item.stages.map((stage, position) => ({
      id: String(position),
      name: stage.name,
      durationMs: stage.duration_ms,
    })),
  };
}

export function parseOperationalSnapshot(value: unknown): OperationalSnapshot {
  // Ajv checks own keys only (`ownProperties`); this root guard also rejects non-plain objects
  // (Map, class instances), since JSON bodies are plain objects.
  const proto = typeof value === "object" && value !== null ? Object.getPrototypeOf(value) : 0;
  if ((proto !== Object.prototype && proto !== null) || !conforms(value))
    throw new OperationalPayloadError();
  const item = value as Wire;
  const { knowledge, executions, usage } = item;
  if (executions.completed + executions.cancelled + executions.failed > executions.total)
    throw new OperationalPayloadError();
  return {
    observedAt: date(item.observed_at),
    apiCommit: item.api_commit,
    availability: item.availability,
    knowledge: {
      state: knowledge.state,
      sourceCommit: knowledge.source_commit,
      corpusVersion: knowledge.corpus_version,
      indexedAt: date(knowledge.indexed_at),
    },
    executions: {
      total: executions.total,
      completed: executions.completed,
      cancelled: executions.cancelled,
      failed: executions.failed,
      firstTokenP50Ms: executions.first_token_p50_ms,
      firstTokenP95Ms: executions.first_token_p95_ms,
    },
    usage: {
      inputTokens: usage.input_tokens,
      outputTokens: usage.output_tokens,
      settledUsd: usage.settled_usd,
      reservedUsd: usage.reserved_usd,
      budgetUsd: usage.budget_usd,
      pricingRevision: usage.pricing_revision,
    },
    traces: item.traces.map(trace),
  };
}
