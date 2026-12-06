import type { Snapshot } from "../db/snapshots.ts";
import { SCORE_MAX, SCORE_MIN, scores } from "../lib/metrics.ts";

export interface HistogramPoint {
  score: number;
  count: number;
}

export function snapshotSeries(snapshot: Snapshot, metricKey: string): HistogramPoint[] {
  return scores().map((score) => ({
    score,
    count: Number(snapshot[`${metricKey}${score}Count`] ?? 0),
  }));
}

export { SCORE_MAX, SCORE_MIN };
