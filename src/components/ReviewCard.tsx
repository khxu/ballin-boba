import type { Review } from "../db/queries.ts";
import { formatDate, formatTimestamp } from "../lib/dates.ts";
import {
  drinkSizeLabel,
  formatSweetness,
  formatToppingsList,
  iceLevelLabel,
  milkTypeLabel,
} from "../lib/drink-config.ts";
import { displayName, formatAverage, formatPrice, scoreChipClass } from "../lib/format.ts";
import { METRICS } from "../lib/metrics.ts";
import { PhotoCarousel } from "./PhotoCarousel.tsx";

/** Plain average across rated dimensions (skipping N/A dimensions). */
function averageScore(review: Review): number {
  let sum = 0;
  let count = 0;
  for (const metric of METRICS) {
    const raw = review[metric.key];
    if (raw != null) {
      const value = Number(raw);
      if (Number.isFinite(value)) {
        sum += value;
        count += 1;
      }
    }
  }
  return count === 0 ? 0 : sum / count;
}

/**
 * One drinker's review card on a drink page: drink order badges, optional ice/size/price,
 * photo carousel, written notes, and edit/delete actions.
 */
export function ReviewCard(
  {
    review,
    isOwn,
    editPath,
    deletePath,
  }: {
    review: Review;
    isOwn: boolean;
    editPath: string;
    deletePath: string;
  },
) {
  const author = displayName(review.authorName);
  const average = averageScore(review);
  const ice = iceLevelLabel(review.iceLevel);
  const size = drinkSizeLabel(review.drinkSize);

  return (
    <article id={`review-${review.id}`} class="rounded-lg border border-neutral-200 bg-white p-4">
      <header class="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span class="font-semibold text-neutral-900">{author}</span>
        {isOwn && (
          <span class="rounded bg-neutral-900 px-1.5 py-0.5 text-xs font-medium text-white">
            you
          </span>
        )}
        <p class="text-sm text-neutral-500">Visited {formatDate(review.visitedAt)}</p>
        {review.priceCents != null && (
          <p class="text-sm text-neutral-600">
            · Paid{" "}
            <span class="font-medium text-neutral-800">{formatPrice(review.priceCents)}</span>
            {size && <span class="text-neutral-500"> ({size})</span>}
          </p>
        )}
        <p class={`ml-auto rounded px-2 py-0.5 text-sm font-semibold tabular-nums ${scoreChipClass(average)}`}>
          {formatAverage(average)} / 10
        </p>
      </header>

      {/* Drink order & visit metadata badges */}
      <div class="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
        <span class="rounded-full bg-neutral-900 px-2 py-0.5 font-medium text-white">
          {formatSweetness(review.sweetnessPct)}
        </span>
        <span class="rounded-full border border-neutral-200 bg-neutral-50 px-2 py-0.5 font-medium text-neutral-800">
          {milkTypeLabel(review.milkType)}
        </span>
        <span class="rounded-full border border-neutral-200 bg-neutral-50 px-2 py-0.5 font-medium text-neutral-800">
          {formatToppingsList(review.toppings)}
        </span>
        {ice && (
          <span class="rounded-full border border-neutral-200 bg-white px-2 py-0.5 text-neutral-600">
            {ice}
          </span>
        )}
        {size && review.priceCents == null && (
          <span class="rounded-full border border-neutral-200 bg-white px-2 py-0.5 text-neutral-600">
            {size}
          </span>
        )}
      </div>

      {review.photos.length > 0 && (
        <div class="mt-3 max-w-lg">
          <PhotoCarousel
            photos={review.photos}
            idPrefix={`drink-review-${review.id}`}
            altPrefix={`${author}'s boba review`}
          />
        </div>
      )}

      <div class="mt-3 text-sm text-neutral-700">
        {review.review
          ? <p class="whitespace-pre-line">{review.review}</p>
          : <p class="italic text-neutral-400">No written notes.</p>}
        <p class="mt-3 text-xs text-neutral-400">
          Added {formatTimestamp(review.createdAt)}
        </p>
      </div>

      {isOwn && (
        <div class="mt-3 flex flex-wrap items-center gap-3 border-t border-neutral-100 pt-3 text-xs">
          <a
            href={editPath}
            class="rounded border border-neutral-300 px-2.5 py-1 font-medium text-neutral-700 hover:bg-neutral-50"
          >
            Edit review
          </a>
          <form
            method="post"
            action={deletePath}
            class="m-0"
            onsubmit="return confirm('Delete this review? This cannot be undone.');"
          >
            <button
              type="submit"
              class="rounded border border-rose-200 px-2.5 py-1 font-medium text-rose-700 hover:bg-rose-50"
            >
              Delete
            </button>
          </form>
        </div>
      )}
    </article>
  );
}
