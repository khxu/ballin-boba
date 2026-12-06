import type { Metric } from "../lib/metrics.ts";
import {
  CATEGORIES,
  NOT_APPLICABLE_VALUE,
  SCORE_MAX,
  SCORE_MIN,
  scores,
} from "../lib/metrics.ts";

/**
 * A 1–10 rating row of radio buttons, with an optional N/A choice for
 * dimensions marked `optional` (Boba Texture, Boba Flavor, Topping Ratio).
 */
export function RatingInput(
  {
    metric,
    value,
    error,
  }: {
    metric: Metric;
    value: number | null | undefined;
    error?: string;
  },
) {
  const category = CATEGORIES[metric.category];
  const inputId = `rating-${metric.key}`;
  const errorId = `${inputId}-error`;
  const isOptional = Boolean(metric.optional);

  const statusLabel = typeof value === "number" && value > 0
    ? `${value} / ${SCORE_MAX}`
    : value === null && isOptional
    ? "N/A"
    : isOptional
    ? "optional / N/A"
    : "required";

  return (
    <div class="py-2" data-rating-metric={metric.key}>
      <div class="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <label for={`${inputId}-1`} class="text-sm font-medium text-neutral-800">
          {metric.label}
          {isOptional && (
            <span class="ml-1 font-normal text-neutral-500">(if applicable)</span>
          )}
        </label>
        <span class="text-xs text-neutral-500">{metric.blurb}</span>
      </div>

      <fieldset
        aria-describedby={error ? errorId : undefined}
        class="mt-1 flex flex-wrap items-center gap-1 border-0 p-0"
      >
        <legend class="sr-only">
          {metric.label}, {SCORE_MIN}–{SCORE_MAX}{isOptional ? " / N/A" : ""}
        </legend>
        {scores().map((score) => (
          <label key={score} class="cursor-pointer">
            <input
              id={`${inputId}-${score}`}
              type="radio"
              name={metric.key}
              value={score}
              class="rating-input sr-only"
              checked={value === score}
              required={!isOptional}
            />
            <span
              class="rating-option flex h-8 w-8 items-center justify-center rounded border text-sm"
              style={{ "--rating-color": category.color }}
            >
              {score}
            </span>
          </label>
        ))}
        {isOptional && (
          <label class="ml-1 cursor-pointer">
            <input
              id={`${inputId}-${NOT_APPLICABLE_VALUE}`}
              type="radio"
              name={metric.key}
              value={NOT_APPLICABLE_VALUE}
              class="rating-input sr-only"
              checked={value === null}
            />
            <span class="rating-option rating-option-na flex h-8 items-center justify-center rounded border px-2.5 text-xs font-medium">
              N/A
            </span>
          </label>
        )}
        <span class="ml-1 text-xs text-neutral-500">{statusLabel}</span>
      </fieldset>

      {error && <p id={errorId} class="mt-1 text-xs text-rose-700">{error}</p>}
    </div>
  );
}
