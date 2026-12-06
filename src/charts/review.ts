import * as Plot from "@observablehq/plot";
import type { Review } from "../db/queries.ts";
import { CATEGORIES, metricLabel, METRICS, SCORE_MAX } from "../lib/metrics.ts";
import { renderPlot } from "./plot.ts";

/**
 * One drinker's scores as a horizontal bar chart with a color-coded bar per
 * dimension (green for Tea & Base, amber for Body & Balance, berry for Boba &
 * Toppings, indigo for Value & Overall).
 */

export interface ScoreBar {
  metric: string;
  label: string;
  score: number | null;
  color: string;
}

export function reviewSeries(review: Review): ScoreBar[] {
  return METRICS.map((metric) => {
    const raw = review[metric.key];
    return {
      metric: metric.key,
      label: metricLabel(metric.key),
      score: raw == null ? null : Number(raw),
      color: CATEGORIES[metric.category].color,
    };
  });
}

/** Plain average across rated dimensions (skipping N/A dimensions). */
export function averageScore(review: Review): number {
  const rated = reviewSeries(review).filter(
    (bar): bar is ScoreBar & { score: number } => bar.score != null && Number.isFinite(bar.score),
  );
  if (rated.length === 0) return 0;
  return rated.reduce((sum, bar) => sum + bar.score, 0) / rated.length;
}

export function renderReviewPlot(review: Review, authorLabel: string): string {
  const data = reviewSeries(review);
  const labelDomain = data.map((d) => d.label);
  const rated = data.filter(
    (d): d is ScoreBar & { score: number } => d.score != null && Number.isFinite(d.score),
  );
  const unrated = data.filter((d) => d.score == null);
  const height = Math.max(250, data.length * 26 + 28);

  return renderPlot({
    width: 620,
    height,
    marginTop: 6,
    marginRight: 28,
    marginBottom: 30,
    marginLeft: 148,
    label: null,
    ariaLabel: `${authorLabel}'s 9-dimension boba rating chart`,
    x: { domain: [0, SCORE_MAX], label: "Score", ticks: 5, grid: true },
    y: { domain: labelDomain, label: null },
    color: { domain: labelDomain, range: data.map((d) => d.color), legend: false },
    marks: [
      Plot.barX(rated, {
        y: "label",
        x: "score",
        fill: (d: ScoreBar) => d.color,
        insetTop: 1.5,
        insetBottom: 1.5,
        title: (d: ScoreBar & { score: number }) => `${d.label}: ${d.score}/${SCORE_MAX}`,
      }),
      ...(unrated.length > 0
        ? [
          Plot.text(unrated, {
            y: "label",
            x: () => 0.2,
            text: () => "N/A",
            textAnchor: "start",
            fill: "#a3a3a3",
            fontSize: 11,
            fontStyle: "italic",
            title: (d: ScoreBar) => `${d.label}: N/A`,
          }),
        ]
        : []),
      Plot.ruleX([0]),
    ],
  }, Plot);
}
