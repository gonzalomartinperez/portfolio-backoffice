// A measurement that may be missing. A missing metric is "unavailable", never zero and never an
// unlabelled placeholder, so a view has to decide how to word the gap.
export type Metric<T> = { kind: "available"; value: T } | { kind: "unavailable" };

export const available = <T>(value: T): Metric<T> => ({ kind: "available", value });

export const unavailable: Metric<never> = { kind: "unavailable" };

/** `numerator / denominator`, unavailable when nothing was observed (no invented 0 %). */
export function ratio(numerator: number, denominator: number): Metric<number> {
  return denominator > 0 ? available(numerator / denominator) : unavailable;
}
