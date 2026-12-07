import { snapshotSeries } from "../charts/aggregate.ts";
import { formatLocationLabel } from "../db/cities.ts";
import type {
  CompareScope,
  Drink,
  DrinkOrderSummary,
  Shop,
  ShopMetricSummary,
} from "../db/queries.ts";
import type { Snapshot } from "../db/snapshots.ts";
import { formatOrderLabel } from "../lib/drink-config.ts";
import { formatAverage, pluralize } from "../lib/format.ts";
import {
  CATEGORIES,
  CATEGORY_ORDER,
  type Category,
  categoryLabel,
  METRICS,
  metricsByCategory,
  SCORE_MAX,
  SCORE_MIN,
} from "../lib/metrics.ts";

interface MetricStats {
  key: string;
  label: string;
  category: Category;
  categoryLabel: string;
  color: string;
  blurb: string;
  average: number | null;
  min: number | null;
  max: number | null;
  count: number;
  counts: number[];
}

interface ComparisonEntry {
  id: string;
  label: string;
  sublabel: string | null;
  href: string | null;
  score: number;
  reviewersCount: number;
  isCurrent: boolean;
}

export function averageFromSnapshot(snapshot: Snapshot): number | null {
  const series = snapshotSeries(snapshot, "overall");
  let total = 0;
  let count = 0;
  for (const pt of series) {
    total += pt.score * pt.count;
    count += pt.count;
  }
  return count === 0 ? null : total / count;
}

function computeMetricStats(snapshot: Snapshot, metricKey: string): {
  average: number | null;
  min: number | null;
  max: number | null;
  count: number;
  counts: number[];
} {
  const series = snapshotSeries(snapshot, metricKey);
  let total = 0;
  let count = 0;
  let min: number | null = null;
  let max: number | null = null;
  const counts: number[] = [];

  for (const point of series) {
    counts.push(point.count);
    if (point.count > 0) {
      total += point.score * point.count;
      count += point.count;
      if (min === null || point.score < min) min = point.score;
      if (max === null || point.score > max) max = point.score;
    }
  }

  return {
    average: count === 0 ? null : total / count,
    min,
    max,
    count,
    counts,
  };
}

function buildComparisonsForMetric(
  metricKey: string,
  currentAvg: number | null,
  currentReviewers: number,
  drink: Drink,
  shop: Shop,
  activeOrder: DrinkOrderSummary,
  shopComparisons: ShopMetricSummary[],
  compareScope: CompareScope,
): ComparisonEntry[] {
  const entries: ComparisonEntry[] = [];

  if (currentAvg != null) {
    entries.push({
      id: "current",
      label: shop.name,
      sublabel: `${drink.name} · ${
        formatOrderLabel(activeOrder.sweetnessPct, activeOrder.milkType, activeOrder.toppings)
      }`,
      href: null,
      score: currentAvg,
      reviewersCount: currentReviewers,
      isCurrent: true,
    });
  }

  for (const other of shopComparisons) {
    if (other.shopId === shop.id) continue;
    const avg = other.metrics[metricKey];
    if (avg == null || !Number.isFinite(avg)) continue;
    const sublabel = compareScope === "all"
      ? formatLocationLabel(other.shopNeighborhood, other.cityName)
      : other.shopNeighborhood ?? other.cityName;
    entries.push({
      id: `shop-${other.shopId}`,
      label: other.shopName,
      sublabel: sublabel || null,
      href: `/${other.shopSlug}`,
      score: avg,
      reviewersCount: other.metricCounts[metricKey] ?? other.reviewersCount,
      isCurrent: false,
    });
  }

  entries.sort((a, b) => {
    if (Math.abs(b.score - a.score) > 0.001) return b.score - a.score;
    if (a.isCurrent !== b.isCurrent) return a.isCurrent ? -1 : 1;
    return a.label.localeCompare(b.label);
  });

  return entries;
}

function scoreToPercent(score: number): number {
  const clamped = Math.max(SCORE_MIN, Math.min(SCORE_MAX, score));
  return ((clamped - SCORE_MIN) / (SCORE_MAX - SCORE_MIN)) * 100;
}

function formatScoreBreakdown(counts: number[]): string {
  const parts: string[] = [];
  for (let i = 0; i < counts.length; i++) {
    if (counts[i] > 0) parts.push(`${i + 1} (${counts[i]})`);
  }
  return parts.join(", ");
}

/**
 * Unified 9-dimension Score Explorer scoped strictly to the active drink order.
 */
export function HistogramGrid(
  {
    snapshot,
    drink,
    shop,
    activeOrder,
    shopComparisons = [],
    compareScope = "city",
    hasOtherCities = false,
    basePath,
  }: {
    snapshot: Snapshot;
    drink: Drink;
    shop: Shop;
    activeOrder: DrinkOrderSummary;
    shopComparisons?: ShopMetricSummary[];
    compareScope?: CompareScope;
    hasOtherCities?: boolean;
    basePath: string;
  },
) {
  const overallAvg = averageFromSnapshot(snapshot);
  const currentReviewers = Number(snapshot.reviewersCount ?? 0);
  const comparisonScopeLabel = compareScope === "all"
    ? "all cities"
    : `${shop.cityName} shops`;
  const orderLabel = formatOrderLabel(
    activeOrder.sweetnessPct,
    activeOrder.milkType,
    activeOrder.toppings,
  );

  const statsList: MetricStats[] = METRICS.map((metric) => {
    const category = CATEGORIES[metric.category];
    const computed = computeMetricStats(snapshot, metric.key);
    return {
      key: metric.key,
      label: metric.label,
      category: metric.category,
      categoryLabel: categoryLabel(metric.category),
      color: category.color,
      blurb: metric.blurb,
      ...computed,
    };
  });

  const defaultKey = "baseFlavor";
  const payloadMetrics: Record<string, {
    key: string;
    label: string;
    category: Category;
    categoryLabel: string;
    color: string;
    blurb: string;
    average: number | null;
    min: number | null;
    max: number | null;
    count: number;
    counts: number[];
    comparisons: ComparisonEntry[];
  }> = {};

  for (const stat of statsList) {
    payloadMetrics[stat.key] = {
      ...stat,
      average: stat.average == null ? null : Number(stat.average.toFixed(2)),
      comparisons: buildComparisonsForMetric(
        stat.key,
        stat.average,
        stat.count,
        drink,
        shop,
        activeOrder,
        shopComparisons,
        compareScope,
      ).map((entry) => ({
        ...entry,
        score: Number(entry.score.toFixed(2)),
      })),
    };
  }

  const explorerPayload = {
    defaultKey,
    drinkName: drink.name,
    shopName: shop.name,
    comparisonScopeLabel,
    defaultSublabel: shop.cityName,
    metrics: payloadMetrics,
  };

  const serializedPayload = JSON.stringify(explorerPayload).replaceAll("<", "\\u003c");

  const svgWidth = 580;
  const plotLeft = 166;
  const plotRight = 532;
  const plotWidth = plotRight - plotLeft;
  const topPad = 32;
  const rowStep = 29;
  const groupGap = 11;

  const rowY = new Map<string, number>();
  const dividerYs: number[] = [];
  let cursorY = topPad + 14;
  let prevCategory: Category | null = null;

  for (const stat of statsList) {
    if (prevCategory !== null && stat.category !== prevCategory) {
      dividerYs.push(cursorY - rowStep / 2 + groupGap / 2 - 2);
      cursorY += groupGap;
    }
    rowY.set(stat.key, cursorY);
    cursorY += rowStep;
    prevCategory = stat.category;
  }

  const plotBottom = cursorY - 6;
  const svgHeight = plotBottom + 32;
  const xForScore = (score: number) =>
    plotLeft + ((Math.max(SCORE_MIN, Math.min(SCORE_MAX, score)) - SCORE_MIN) / (SCORE_MAX - SCORE_MIN)) *
      plotWidth;

  const initialMetric = payloadMetrics[defaultKey] ?? payloadMetrics[METRICS[0].key];
  const initialRank = initialMetric.comparisons.findIndex((c) => c.isCurrent) + 1;
  const ticks = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  const configParam = `config=${encodeURIComponent(activeOrder.configKey)}`;

  return (
    <section
      id="score-explorer"
      class="score-explorer rounded-xl border border-neutral-200 bg-white p-4 sm:p-5"
      data-score-explorer="true"
      aria-labelledby="score-explorer-heading"
    >
      <div class="mb-3">
        <h2 id="score-explorer-heading" class="text-lg font-semibold text-neutral-900">
          Score profile for {orderLabel}
        </h2>
        <p class="mt-0.5 text-xs text-neutral-500">
          Hover or click any dimension to compare against other {comparisonScopeLabel}.
        </p>
      </div>

      <p class="mb-3 text-xs text-neutral-500">
        Latest visit per drinker for this order · {pluralize(currentReviewers, "drinker")}
        {Number(snapshot.reviewsCount) !== currentReviewers &&
          ` · ${pluralize(Number(snapshot.reviewsCount), "visit")}`}
      </p>

      <div class="grid gap-5 lg:grid-cols-[minmax(0,1fr)_17rem] lg:items-start">
        <div class="rounded-lg border border-neutral-100 bg-neutral-50/40 p-2 sm:p-3">
          <svg
            viewBox={`0 0 ${svgWidth} ${svgHeight}`}
            class="se-svg h-auto w-full select-none"
            role="img"
            aria-label={`9-dimension score dot plot for ${drink.name} (${orderLabel}) at ${shop.name}`}
          >
            {ticks.map((tick) => {
              const x = xForScore(tick);
              const isMajor = tick === 1 || tick === 5 || tick === 10;
              return (
                <g key={tick}>
                  <line
                    x1={x}
                    y1={topPad}
                    x2={x}
                    y2={plotBottom}
                    stroke={isMajor ? "#d4c3b0" : "#ece2d7"}
                    stroke-width={isMajor ? 1.2 : 1}
                  />
                  <text
                    x={x}
                    y={topPad - 10}
                    text-anchor="middle"
                    fill="#664c38"
                    font-size="11"
                    font-weight={isMajor ? "600" : "400"}
                  >
                    {tick}
                  </text>
                  <text
                    x={x}
                    y={plotBottom + 18}
                    text-anchor="middle"
                    fill="#664c38"
                    font-size="11"
                    font-weight={isMajor ? "600" : "400"}
                  >
                    {tick}
                  </text>
                </g>
              );
            })}

            {dividerYs.map((y, idx) => (
              <line
                key={idx}
                x1={8}
                y1={y}
                x2={svgWidth - 8}
                y2={y}
                stroke="#e5d7c8"
                stroke-dasharray="3 3"
              />
            ))}

            {overallAvg != null && (
              <g>
                <line
                  x1={xForScore(overallAvg)}
                  y1={topPad - 2}
                  x2={xForScore(overallAvg)}
                  y2={plotBottom + 2}
                  stroke="#5c4330"
                  stroke-width="1.25"
                  stroke-dasharray="4 3"
                  opacity="0.55"
                />
                <text
                  x={Math.min(xForScore(overallAvg) + 4, plotRight - 46)}
                  y={topPad + 9}
                  fill="#5c4330"
                  font-size="9.5"
                  font-weight="600"
                >
                  Overall {formatAverage(overallAvg)}
                </text>
              </g>
            )}

            {statsList.map((stat) => {
              const y = rowY.get(stat.key) ?? topPad;
              const isActive = stat.key === defaultKey;
              const avg = stat.average;
              const cx = avg != null ? xForScore(avg) : plotLeft;
              const hasRange = stat.min != null && stat.max != null && stat.min !== stat.max;
              const ariaLabel = avg != null
                ? `${stat.label}: ${formatAverage(avg)} out of 10 (${stat.blurb})`
                : `${stat.label}: N/A`;

              return (
                <g
                  key={stat.key}
                  class={`se-row${isActive ? " is-active" : ""}`}
                  data-metric-key={stat.key}
                  tabindex={0}
                  role="button"
                  aria-label={ariaLabel}
                  aria-pressed={isActive ? "true" : "false"}
                >
                  <rect
                    class="se-row-bg"
                    x={4}
                    y={y - 13}
                    width={svgWidth - 8}
                    height={26}
                    rx={6}
                  />
                  <circle cx={16} cy={y} r={3.5} fill={stat.color} />
                  <text
                    class="se-row-label"
                    x={156}
                    y={y + 4}
                    text-anchor="end"
                    font-size="12"
                    fill="#4a3525"
                  >
                    {stat.label}
                  </text>
                  <line
                    x1={plotLeft}
                    y1={y}
                    x2={plotRight}
                    y2={y}
                    stroke="#e5d7c8"
                    stroke-width="1"
                  />
                  {hasRange && stat.min != null && stat.max != null && (
                    <line
                      class="se-whisker"
                      x1={xForScore(stat.min)}
                      y1={y}
                      x2={xForScore(stat.max)}
                      y2={y}
                      stroke={stat.color}
                      stroke-width="2.5"
                      stroke-linecap="round"
                      opacity="0.32"
                    />
                  )}
                  {avg != null
                    ? (
                      <>
                        <circle class="se-halo" cx={cx} cy={y} r={12} fill={stat.color} />
                        <circle
                          class="se-dot"
                          cx={cx}
                          cy={y}
                          r={6}
                          fill={stat.color}
                          stroke="#ffffff"
                          stroke-width="2"
                        />
                        <text
                          class="se-score-text"
                          x={plotRight + 10}
                          y={y + 4}
                          text-anchor="start"
                          font-size="12"
                          fill="#4a3525"
                        >
                          {formatAverage(avg)}
                        </text>
                      </>
                    )
                    : (
                      <text
                        class="se-score-text"
                        x={plotRight + 10}
                        y={y + 4}
                        text-anchor="start"
                        font-size="11"
                        fill="#a3907e"
                      >
                        N/A
                      </text>
                    )}
                </g>
              );
            })}
          </svg>
        </div>

        <aside class="rounded-lg border border-neutral-200 bg-neutral-50/60 p-3" aria-label="Dimension index">
          <div class="mb-2 flex items-baseline justify-between gap-2">
            <h3 class="text-xs font-semibold uppercase tracking-wide text-neutral-600">
              Dimension index
            </h3>
            <span class="text-[11px] text-neutral-400">Hover or click</span>
          </div>

          <div class="space-y-3">
            {CATEGORY_ORDER.map((categoryKey) => {
              const cat = CATEGORIES[categoryKey];
              const catMetrics = metricsByCategory(categoryKey);
              return (
                <div key={categoryKey}>
                  <p class="mb-1 flex items-center gap-1.5 px-1.5 text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
                    <span class="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: cat.color }} />
                    {cat.label}
                  </p>
                  <ul class="space-y-0.5">
                    {catMetrics.map((metric) => {
                      const stat = payloadMetrics[metric.key];
                      const isActive = metric.key === defaultKey;
                      return (
                        <li key={metric.key}>
                          <button
                            type="button"
                            class={`se-index-btn flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs transition${
                              isActive ? " is-active" : ""
                            }`}
                            data-metric-key={metric.key}
                            aria-pressed={isActive ? "true" : "false"}
                            title={stat.blurb}
                          >
                            <span class="flex min-w-0 items-center gap-1.5">
                              <span
                                class="se-index-dot h-2 w-2 shrink-0 rounded-full"
                                style={{ backgroundColor: cat.color }}
                              />
                              <span class="truncate">{stat.label}</span>
                            </span>
                            <span class="se-index-score shrink-0 font-semibold tabular-nums">
                              {stat.average != null ? formatAverage(stat.average) : "N/A"}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })}
          </div>
        </aside>
      </div>

      {/* Live Cross-Shop Comparison Panel */}
      <div class="mt-5 rounded-lg border border-neutral-200 bg-neutral-50/70 p-4" data-se-comparison="true">
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 class="flex items-center gap-2 text-sm font-semibold text-neutral-900">
              <span
                class="inline-block h-2.5 w-2.5 rounded-full"
                data-se-comp-dot="true"
                style={{ backgroundColor: initialMetric.color }}
              />
              <span data-se-comp-title="true">
                {initialMetric.label} across {comparisonScopeLabel}
              </span>
            </h3>
            <p class="mt-0.5 text-xs text-neutral-600" data-se-comp-blurb="true">
              {initialMetric.blurb}
            </p>
          </div>
          <div class="flex flex-wrap items-center gap-2 text-xs">
            {hasOtherCities && (
              <div
                class="inline-flex rounded-full border border-neutral-200 bg-white p-0.5 text-[11px]"
                role="navigation"
                aria-label="Comparison scope"
              >
                <a
                  href={`${basePath}?${configParam}#score-explorer`}
                  class={`rounded-full px-2 py-0.5 font-medium ${
                    compareScope === "city"
                      ? "bg-neutral-900 text-white"
                      : "text-neutral-600 hover:text-neutral-900"
                  }`}
                >
                  {shop.cityName}
                </a>
                <a
                  href={`${basePath}?${configParam}&compare=all#score-explorer`}
                  class={`rounded-full px-2 py-0.5 font-medium ${
                    compareScope === "all"
                      ? "bg-neutral-900 text-white"
                      : "text-neutral-600 hover:text-neutral-900"
                  }`}
                >
                  All cities
                </a>
              </div>
            )}
            <span
              class="rounded-full border border-neutral-200 bg-white px-2.5 py-0.5 font-medium text-neutral-700"
              data-se-comp-rank="true"
            >
              {initialRank > 0 && initialMetric.comparisons.length > 1
                ? `Rank #${initialRank} of ${initialMetric.comparisons.length}`
                : pluralize(initialMetric.count, "drinker")}
            </span>
            <span class="text-neutral-500" data-se-comp-breakdown="true">
              {initialMetric.min != null && initialMetric.max != null
                ? initialMetric.min === initialMetric.max
                  ? `All scored ${initialMetric.min}`
                  : `Range ${initialMetric.min}–${initialMetric.max}`
                : "No ratings yet"}
            </span>
          </div>
        </div>

        <div class="mt-4 space-y-2.5" data-se-comp-list="true">
          {initialMetric.comparisons.length === 0
            ? (
              <p class="text-xs text-neutral-500">
                No shop comparisons available yet for this dimension.
              </p>
            )
            : initialMetric.comparisons.map((entry) => {
              const pct = scoreToPercent(entry.score);
              const delta = initialMetric.average != null && !entry.isCurrent
                ? entry.score - initialMetric.average
                : null;
              const deltaLabel = delta == null
                ? null
                : Math.abs(delta) < 0.05
                ? "same"
                : `${delta > 0 ? "+" : "−"}${Math.abs(delta).toFixed(1)}`;

              return (
                <div
                  key={entry.id}
                  class={`se-comp-row grid items-center gap-2 rounded-lg border px-3 py-2 sm:grid-cols-[12.5rem_minmax(0,1fr)_5.5rem] ${
                    entry.isCurrent
                      ? "border-neutral-900/20 bg-white shadow-sm"
                      : "border-neutral-200/70 bg-white/70"
                  }`}
                >
                  <div class="min-w-0">
                    <div class="flex items-center gap-1.5">
                      {entry.href
                        ? (
                          <a
                            href={entry.href}
                            class="truncate text-xs font-semibold text-neutral-800 hover:underline"
                          >
                            {entry.label}
                          </a>
                        )
                        : (
                          <span class="truncate text-xs font-bold text-neutral-950">
                            {entry.label}
                          </span>
                        )}
                      {entry.isCurrent && (
                        <span class="shrink-0 rounded bg-neutral-900 px-1.5 py-0.5 text-[10px] font-medium text-white">
                          this order
                        </span>
                      )}
                    </div>
                    <p class="truncate text-[11px] text-neutral-500">
                      {entry.sublabel ? `${entry.sublabel} · ` : ""}
                      {pluralize(entry.reviewersCount, "rating")}
                    </p>
                  </div>

                  <div class="relative flex h-6 items-center" aria-hidden="true">
                    <div class="h-1.5 w-full rounded-full bg-neutral-200/80" />
                    <div
                      class="absolute left-0 h-1.5 rounded-full"
                      style={{
                        width: `${pct}%`,
                        backgroundColor: initialMetric.color,
                        opacity: entry.isCurrent ? "0.9" : "0.45",
                      }}
                    />
                    <span
                      class="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-sm"
                      style={{
                        left: `${pct}%`,
                        width: entry.isCurrent ? "14px" : "10px",
                        height: entry.isCurrent ? "14px" : "10px",
                        backgroundColor: initialMetric.color,
                        opacity: entry.isCurrent ? "1" : "0.75",
                      }}
                    />
                  </div>

                  <div class="flex items-baseline justify-end gap-1.5 text-right tabular-nums">
                    <span class="text-sm font-bold text-neutral-900">
                      {formatAverage(entry.score)}
                    </span>
                    {deltaLabel && (
                      <span
                        class={delta! > 0.05
                          ? "text-[11px] font-medium text-emerald-700"
                          : delta! < -0.05
                          ? "text-[11px] font-medium text-rose-700"
                          : "text-[11px] font-medium text-neutral-400"}
                      >
                        {deltaLabel}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
        </div>
      </div>

      {/* Accessible HTML table fallback */}
      <details class="mt-4 text-xs text-neutral-600">
        <summary class="cursor-pointer font-medium hover:text-neutral-900">
          View score breakdown table
        </summary>
        <div class="mt-2 overflow-x-auto">
          <table class="w-full border-collapse text-left">
            <thead>
              <tr class="border-b border-neutral-200 text-neutral-500">
                <th class="py-1.5 pr-3">Dimension</th>
                <th class="py-1.5 pr-3">Avg</th>
                <th class="py-1.5 pr-3">Ratings</th>
                <th class="py-1.5">Score breakdown</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-neutral-100">
              {statsList.map((stat) => (
                <tr key={stat.key}>
                  <td class="py-1.5 pr-3 font-medium text-neutral-800">{stat.label}</td>
                  <td class="py-1.5 pr-3 tabular-nums">
                    {stat.average != null ? formatAverage(stat.average) : "N/A"}
                  </td>
                  <td class="py-1.5 pr-3 tabular-nums">{stat.count}</td>
                  <td class="py-1.5 text-neutral-500">
                    {stat.count > 0 ? formatScoreBreakdown(stat.counts) : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>

      <div class="sr-only" aria-live="polite" data-se-live="true" />
      <script
        type="application/json"
        data-se-data="true"
        dangerouslySetInnerHTML={{ __html: serializedPayload }}
      />
      <script src="/score-explorer.js" defer />
    </section>
  );
}
