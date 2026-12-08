import { ratio } from "../../../shared/metric/metric.ts";
import type { ExecutionTrace, OperationalSnapshot, RunOutcome } from "./models.ts";

export function summarizeOperations(snapshot: OperationalSnapshot) {
  const { executions, usage } = snapshot;
  const accountedUsd = usage.settledUsd + usage.reservedUsd;
  return {
    completionShare: ratio(executions.completed, executions.total),
    unclassified: Math.max(
      0,
      executions.total - executions.completed - executions.cancelled - executions.failed,
    ),
    accountedUsd,
    budgetShare: ratio(accountedUsd, usage.budgetUsd),
    remainingUsd: Math.max(0, usage.budgetUsd - accountedUsd),
  };
}

export function selectTraces(
  traces: readonly ExecutionTrace[],
  outcome: RunOutcome | "all",
  query: string,
) {
  const search = query.trim().toLowerCase().slice(0, 32);
  return traces.filter(
    (trace) =>
      (outcome === "all" || trace.outcome === outcome) && trace.id.toLowerCase().includes(search),
  );
}
