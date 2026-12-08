import type { Metric } from "#shared/metric/metric.ts";
import type { numberFormat } from "#shared/ui/intl.ts";
import type { summarizeOperations } from "../domain/insights";
import type { OperationalRead } from "../domain/models";
import type { OperationsLocale, operationsCopy } from "./copy";

export const shareOf = (metric: Metric<number>): number | null =>
  metric.kind === "available" ? metric.value : null;

export function Timestamp({ value }: { value: string }) {
  return <time dateTime={value}>{value.replace("T", " ").replace(/(?:\.\d+)?Z$/, " UTC")}</time>;
}

export type Copy = (typeof operationsCopy)[OperationsLocale];
export type Snapshot = Extract<OperationalRead, { kind: "available" }>["snapshot"];
export type Insights = ReturnType<typeof summarizeOperations>;
export type Format = ReturnType<typeof numberFormat>;
export type Formats = { format: Format; money: Format; percent: Format };
