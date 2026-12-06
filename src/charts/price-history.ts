import * as Plot from "@observablehq/plot";
import type { PriceObservation } from "../db/queries.ts";
import { formatDate } from "../lib/dates.ts";
import { drinkSizeLabel } from "../lib/drink-config.ts";
import { displayName, formatPrice } from "../lib/format.ts";
import { renderPlot } from "./plot.ts";

/**
 * Server-rendered price history trend chart for a drink.
 */

interface PricePoint {
  date: Date;
  observedAt: string;
  dollars: number;
  priceCents: number;
  drinkSize: string | null;
  authorName: string | null;
}

interface DailyPricePoint {
  date: Date;
  observedAt: string;
  dollars: number;
}

function parseUtcDate(ymd: string): Date {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function median(sorted: number[]): number {
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function dailyPriceSeries(observations: PriceObservation[]): DailyPricePoint[] {
  const byDate = new Map<string, number[]>();
  for (const obs of observations) {
    const list = byDate.get(obs.observedAt) ?? [];
    list.push(obs.priceCents);
    byDate.set(obs.observedAt, list);
  }
  return [...byDate.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([observedAt, centsList]) => {
      const sorted = [...centsList].sort((a, b) => a - b);
      return {
        date: parseUtcDate(observedAt),
        observedAt,
        dollars: median(sorted) / 100,
      };
    });
}

function tooltipFor(point: PricePoint): string {
  const sizeLabel = drinkSizeLabel(point.drinkSize);
  const sizeDetail = sizeLabel ? ` (${sizeLabel})` : "";
  return `${formatDate(point.observedAt)}: ${formatPrice(point.priceCents)}${sizeDetail} — ${
    displayName(point.authorName)
  }`;
}

export function renderPriceHistoryPlot(
  observations: PriceObservation[],
  drinkName: string,
): string | null {
  const daily = dailyPriceSeries(observations);
  if (daily.length < 2) return null;

  const points: PricePoint[] = observations.map((obs) => ({
    date: parseUtcDate(obs.observedAt),
    observedAt: obs.observedAt,
    dollars: obs.priceCents / 100,
    priceCents: obs.priceCents,
    drinkSize: obs.drinkSize,
    authorName: obs.authorName,
  }));

  const dollarValues = points.map((p) => p.dollars);
  const minDollars = Math.min(...dollarValues);
  const maxDollars = Math.max(...dollarValues);
  const spread = maxDollars - minDollars;
  const pad = spread === 0 ? Math.max(0.75, maxDollars * 0.15) : Math.max(0.5, spread * 0.25);
  const yMin = Math.max(0, Math.floor((minDollars - pad) * 2) / 2);
  const yMax = Math.ceil((maxDollars + pad) * 2) / 2;

  return renderPlot({
    width: 720,
    height: 200,
    marginTop: 14,
    marginRight: 20,
    marginBottom: 32,
    marginLeft: 52,
    label: null,
    ariaLabel: `Price history chart for ${drinkName}`,
    x: {
      type: "utc",
      label: null,
      ticks: Math.min(daily.length, 6),
    },
    y: {
      label: null,
      grid: true,
      domain: [yMin, yMax],
      ticks: 5,
      tickFormat: (d: number) => `$${Number.isInteger(d) ? d : d.toFixed(2)}`,
    },
    marks: [
      Plot.lineY(daily, {
        x: "date",
        y: "dollars",
        stroke: "#b45309",
        strokeWidth: 2,
      }),
      Plot.dot(points, {
        x: "date",
        y: "dollars",
        r: 4,
        fill: "#b45309",
        stroke: "#ffffff",
        strokeWidth: 1.5,
        title: (d: PricePoint) => tooltipFor(d),
      }),
    ],
  }, Plot);
}
