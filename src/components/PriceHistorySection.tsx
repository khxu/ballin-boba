import { renderPriceHistoryPlot } from "../charts/price-history.ts";
import type { PriceObservation } from "../db/queries.ts";
import { formatDate } from "../lib/dates.ts";
import { drinkSizeLabel } from "../lib/drink-config.ts";
import { displayName, formatPrice, formatPriceChange } from "../lib/format.ts";

/**
 * Historical pricing section for a drink page.
 */
export function PriceHistorySection(
  {
    priceHistory,
    latestPrice,
    drinkName,
  }: {
    priceHistory: PriceObservation[];
    latestPrice: PriceObservation | null;
    drinkName: string;
  },
) {
  if (!latestPrice || priceHistory.length === 0) {
    return (
      <section class="rounded-lg border border-dashed border-neutral-300 bg-white/60 p-4 text-sm text-neutral-600">
        <h2 class="text-base font-semibold text-neutral-900">Price history</h2>
        <p class="mt-1">
          No prices recorded yet. Enter the cup price next time you review this drink to track how
          prices change over time.
        </p>
      </section>
    );
  }

  const firstPrice = priceHistory[0];
  const chartSvg = renderPriceHistoryPlot(priceHistory, drinkName);
  const newestFirst = [...priceHistory].reverse();
  const latestSize = drinkSizeLabel(latestPrice.drinkSize);
  const priceChange = priceHistory.length >= 2
    ? formatPriceChange(firstPrice.priceCents, latestPrice.priceCents)
    : null;

  return (
    <section id="price-history" class="rounded-lg border border-neutral-200 bg-white p-4">
      <div class="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 class="text-lg font-semibold">Price history</h2>
        <p class="text-sm text-neutral-500">
          Latest:{" "}
          <strong class="text-neutral-900">{formatPrice(latestPrice.priceCents)}</strong>
          {latestSize && <span> ({latestSize})</span>}
          {priceChange && (
            <span> · {priceChange} since {formatDate(firstPrice.observedAt)}</span>
          )}
        </p>
      </div>

      {chartSvg
        ? (
          <div class="mb-4" dangerouslySetInnerHTML={{ __html: chartSvg }} />
        )
        : (
          <p class="mb-4 text-xs text-neutral-500">
            Record a price on another date to chart the trend over time.
          </p>
        )}

      <details class="text-sm">
        <summary class="cursor-pointer font-medium text-neutral-700 hover:text-neutral-900">
          Price log ({priceHistory.length})
        </summary>
        <ul class="mt-2 divide-y divide-neutral-100 text-xs">
          {newestFirst.map((obs) => {
            const size = drinkSizeLabel(obs.drinkSize);
            return (
              <li key={obs.id} class="flex flex-wrap items-center justify-between gap-2 py-1.5">
                <span class="text-neutral-600">
                  {formatDate(obs.observedAt)} · {displayName(obs.authorName)}
                </span>
                <span class="font-medium tabular-nums text-neutral-900">
                  {formatPrice(obs.priceCents)}
                  {size ? <span class="font-normal text-neutral-500"> ({size})</span> : ""}
                </span>
              </li>
            );
          })}
        </ul>
      </details>
    </section>
  );
}
