import { type Metric, ratio } from "../../../shared/metric/metric.ts";

export interface FeedbackSnapshot {
  observedAt: string;
  up: number;
  down: number;
}
export type FeedbackRead =
  | { kind: "disabled" }
  | { kind: "unavailable" }
  | { kind: "available"; snapshot: FeedbackSnapshot };
export function helpfulShare(snapshot: FeedbackSnapshot): Metric<number> {
  return ratio(snapshot.up, snapshot.up + snapshot.down);
}
