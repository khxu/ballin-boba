import { dateInputMax } from "../lib/dates.ts";
import {
  CANONICAL_TOPPINGS,
  DRINK_SIZE_ORDER,
  DRINK_SIZES,
  ICE_LEVEL_ORDER,
  ICE_LEVELS,
  MAX_CUSTOM_TOPPINGS_LENGTH,
  MILK_TYPE_ORDER,
  MILK_TYPES,
  SWEETNESS_LEVELS,
} from "../lib/drink-config.ts";
import { CATEGORIES, CATEGORY_ORDER, metricsByCategory } from "../lib/metrics.ts";
import { MAX_PHOTOS_PER_REVIEW, type ReviewPhoto } from "../lib/photos.ts";
import type { FieldErrors, ReviewInput } from "../lib/validation.ts";
import { MAX_REVIEW_LENGTH } from "../lib/validation.ts";
import { RatingInput } from "./RatingInput.tsx";

/**
 * Shared fields for the segregated order build (Sweetness %, Milk Type, Toppings),
 * visit details (price, size, ice), R2 photos, 9 dimensions, and written notes.
 * Reused by both `ReviewForm` and `AddShopForm`.
 */
export function ReviewFields(
  {
    values,
    errors,
    milkApplicable = true,
    existingPhotos = [],
    stripPhotoMetadata = true,
  }: {
    values: ReviewInput;
    errors: FieldErrors;
    milkApplicable?: boolean;
    existingPhotos?: ReviewPhoto[];
    stripPhotoMetadata?: boolean;
  },
) {
  const selectedToppingSet = new Set(values.selectedToppings);

  return (
    <>
      {/* 1. Visit date */}
      <section class="min-w-0 overflow-hidden rounded-lg border border-neutral-200 bg-white p-4">
        <label for="visitedAt" class="block text-sm font-semibold text-neutral-800">
          Date visited
        </label>
        <input
          id="visitedAt"
          name="visitedAt"
          type="date"
          required
          value={values.visitedAt}
          max={dateInputMax()}
          class="mt-2 block w-full min-w-0 max-w-full rounded border border-neutral-300 px-2.5 py-1.5 text-sm sm:w-auto sm:min-w-[12rem]"
        />
        {errors.visitedAt && <p class="mt-1 text-xs text-rose-700">{errors.visitedAt}</p>}
      </section>

      {/* 2. Exact Order Build (Segregating axes: Sweetness %, Milk Type, Toppings) */}
      <fieldset
        aria-labelledby="order-build-heading"
        class="min-w-0 space-y-5 rounded-lg border border-neutral-200 bg-white p-4"
      >
        <div>
          <h2 id="order-build-heading" class="text-sm font-semibold text-neutral-900">
            Exact order build
          </h2>
          <p class="mt-0.5 text-xs text-neutral-500">
            Reviews are grouped separately by sweetness %, milk type, and toppings so ratings compare
            apples to apples.
          </p>
        </div>

        {/* Sweetness % (REQUIRED) */}
        <div>
          <p class="text-sm font-medium text-neutral-800">
            Sweetness % <span class="text-rose-700">*</span>
          </p>
          <div class="mt-2 flex flex-wrap gap-1.5">
            {SWEETNESS_LEVELS.map((pct) => (
              <label key={pct} class="cursor-pointer">
                <input
                  type="radio"
                  name="sweetnessPct"
                  value={pct}
                  checked={values.sweetnessPct === pct}
                  required
                  class="pill-input sr-only"
                />
                <span class="pill-option inline-flex items-center rounded-full border px-3 py-1 text-xs font-medium tabular-nums">
                  {pct}%
                </span>
              </label>
            ))}
          </div>
          {errors.sweetnessPct && <p class="mt-1 text-xs text-rose-700">{errors.sweetnessPct}</p>}
        </div>

        {/* Milk Type (REQUIRED when milkApplicable) */}
        <div>
          <label for="milkType" class="block text-sm font-medium text-neutral-800">
            Milk type{" "}
            {milkApplicable
              ? <span class="text-rose-700">*</span>
              : <span class="font-normal text-neutral-500">(defaults to No milk / N/A)</span>}
          </label>
          <select
            id="milkType"
            name="milkType"
            required={milkApplicable}
            class="mt-1.5 w-full rounded border border-neutral-300 bg-white px-2.5 py-1.5 text-sm sm:w-72"
          >
            <option value="" selected={values.milkType === ""}>
              {milkApplicable ? "Choose milk type…" : "No milk / N/A"}
            </option>
            {MILK_TYPE_ORDER.map((key) => (
              <option key={key} value={key} selected={values.milkType === key}>
                {MILK_TYPES[key].label}
              </option>
            ))}
          </select>
          {errors.milkType && <p class="mt-1 text-xs text-rose-700">{errors.milkType}</p>}
        </div>

        {/* Toppings (canonical multi-select + optional custom) */}
        <div>
          <p class="text-sm font-medium text-neutral-800">
            Toppings added{" "}
            <span class="font-normal text-neutral-500">(leave all unchecked for none)</span>
          </p>
          <div class="mt-2 flex flex-wrap gap-1.5">
            {CANONICAL_TOPPINGS.map((topping) => (
              <label key={topping.slug} class="cursor-pointer">
                <input
                  type="checkbox"
                  name="toppings"
                  value={topping.slug}
                  checked={selectedToppingSet.has(topping.slug)}
                  class="pill-input sr-only"
                />
                <span class="pill-option inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-medium">
                  {topping.label}
                </span>
              </label>
            ))}
          </div>
          <div class="mt-3">
            <label for="customToppings" class="block text-xs font-medium text-neutral-600">
              Other topping(s) <span class="font-normal text-neutral-400">(comma-separated, optional)</span>
            </label>
            <input
              id="customToppings"
              name="customToppings"
              type="text"
              maxlength={MAX_CUSTOM_TOPPINGS_LENGTH}
              value={values.customToppings}
              placeholder="e.g. Osmanthus jelly, mochi"
              class="mt-1 w-full rounded border border-neutral-300 px-2.5 py-1.5 text-sm sm:w-80"
            />
          </div>
          {errors.toppings && <p class="mt-1 text-xs text-rose-700">{errors.toppings}</p>}
        </div>
      </fieldset>

      {/* 3. Optional visit details & price */}
      <fieldset
        aria-labelledby="visit-details-heading"
        class="min-w-0 rounded-lg border border-neutral-200 bg-white p-4"
      >
        <h2 id="visit-details-heading" class="text-sm font-semibold text-neutral-800">
          Cup size, ice &amp; price{" "}
          <span class="font-normal text-neutral-500">(optional — does not split builds)</span>
        </h2>
        <div class="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label for="drinkSize" class="block text-xs font-medium text-neutral-700">
              Cup size
            </label>
            <select
              id="drinkSize"
              name="drinkSize"
              class="mt-1 w-full rounded border border-neutral-300 bg-white px-2.5 py-1.5 text-sm"
            >
              <option value="" selected={values.drinkSize === ""}>Not specified</option>
              {DRINK_SIZE_ORDER.map((key) => (
                <option key={key} value={key} selected={values.drinkSize === key}>
                  {DRINK_SIZES[key]}
                </option>
              ))}
            </select>
            {errors.drinkSize && <p class="mt-1 text-xs text-rose-700">{errors.drinkSize}</p>}
          </div>

          <div>
            <label for="iceLevel" class="block text-xs font-medium text-neutral-700">
              Ice level
            </label>
            <select
              id="iceLevel"
              name="iceLevel"
              class="mt-1 w-full rounded border border-neutral-300 bg-white px-2.5 py-1.5 text-sm"
            >
              <option value="" selected={values.iceLevel === ""}>Not specified</option>
              {ICE_LEVEL_ORDER.map((key) => (
                <option key={key} value={key} selected={values.iceLevel === key}>
                  {ICE_LEVELS[key]}
                </option>
              ))}
            </select>
            {errors.iceLevel && <p class="mt-1 text-xs text-rose-700">{errors.iceLevel}</p>}
          </div>

          <div>
            <label for="price" class="block text-xs font-medium text-neutral-700">
              Price paid (before tax)
            </label>
            <div class="relative mt-1">
              <span class="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-sm text-neutral-500">
                $
              </span>
              <input
                id="price"
                name="price"
                type="text"
                inputmode="decimal"
                placeholder="6.75"
                value={values.price}
                class="w-full rounded border border-neutral-300 py-1.5 pl-6 pr-2.5 text-sm"
              />
            </div>
            {errors.price && <p class="mt-1 text-xs text-rose-700">{errors.price}</p>}
          </div>
        </div>
      </fieldset>

      {/* 4. 9 Rating Dimensions */}
      {CATEGORY_ORDER.map((categoryKey) => {
        const cat = CATEGORIES[categoryKey];
        const catMetrics = metricsByCategory(categoryKey);
        return (
          <section
            key={categoryKey}
            class="rounded-lg border border-neutral-200 bg-white p-4"
          >
            <h2 class="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-neutral-700">
              <span class="inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: cat.color }} />
              {cat.label}
            </h2>
            <div class="mt-1 divide-y divide-neutral-100">
              {catMetrics.map((metric) => (
                <RatingInput
                  key={metric.key}
                  metric={metric}
                  value={values.ratings[metric.key]}
                  error={errors[metric.key]}
                />
              ))}
            </div>
          </section>
        );
      })}

      {/* 5. Review Photos (R2) */}
      <fieldset
        aria-labelledby="photos-heading"
        class="min-w-0 rounded-lg border border-neutral-200 bg-white p-4"
      >
        <label
          for="photos"
          id="photos-heading"
          class="block text-sm font-semibold text-neutral-800"
        >
          Photos{" "}
          <span class="font-normal text-neutral-500">
            (optional, up to {MAX_PHOTOS_PER_REVIEW} JPEG/PNG/WebP, max 5 MB each)
          </span>
        </label>

        {existingPhotos.length > 0 && (
          <div class="mt-3">
            <p class="mb-2 text-xs text-neutral-600">
              Current photos (check any you want to remove):
            </p>
            <div class="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {existingPhotos.map((photo, idx) => (
                <label
                  key={photo.id}
                  class="flex cursor-pointer flex-col gap-1.5 rounded border border-neutral-200 p-1.5"
                >
                  <img
                    src={photo.url}
                    alt={`Uploaded photo ${idx + 1}`}
                    class="aspect-square w-full rounded object-cover"
                  />
                  <span class="flex items-center gap-1.5 text-xs text-rose-700">
                    <input type="checkbox" name="removePhotoIds" value={photo.id} />
                    Remove
                  </span>
                </label>
              ))}
            </div>
          </div>
        )}

        <div class="mt-3">
          <input
            id="photos"
            name="photos"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            class="block w-full text-sm text-neutral-700 file:mr-3 file:rounded file:border file:border-neutral-300 file:bg-neutral-50 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-neutral-800 hover:file:bg-neutral-100"
          />
        </div>
        <input type="hidden" name="stripPhotoMetadataPresent" value="1" />
        <div
          data-photo-exif-option="true"
          class="mt-3 rounded border border-neutral-200 bg-neutral-50 px-3 py-2.5"
        >
          <label class="flex cursor-pointer items-start gap-2.5 text-sm text-neutral-800">
            <input
              id="stripPhotoMetadata"
              name="stripPhotoMetadata"
              type="checkbox"
              value="1"
              checked={stripPhotoMetadata}
              class="mt-0.5 h-4 w-4 shrink-0 rounded border-neutral-300"
            />
            <span>
              <span class="font-medium text-neutral-900">
                Remove location &amp; photo metadata (EXIF)
              </span>
              <span class="mt-0.5 block text-xs text-neutral-600">
                Strips GPS coordinates, camera info, and other EXIF/XMP metadata from attached
                photos before saving (photo orientation is preserved).
              </span>
            </span>
          </label>
        </div>
        {errors.photos && <p class="mt-1.5 text-xs text-rose-700">{errors.photos}</p>}
        <script src="/photo-upload.js" defer />
      </fieldset>

      {/* 6. Written Notes */}
      <section class="rounded-lg border border-neutral-200 bg-white p-4">
        <label for="review" class="block text-sm font-semibold text-neutral-800">
          Tasting notes <span class="font-normal text-neutral-500">(optional)</span>
        </label>
        <textarea
          id="review"
          name="review"
          rows={4}
          maxlength={MAX_REVIEW_LENGTH}
          placeholder="How was the tea strength, milk creaminess, boba chew, or topping balance?"
          class="mt-2 w-full rounded border border-neutral-300 px-3 py-2 text-sm"
        >
          {values.review ?? ""}
        </textarea>
        {errors.review && <p class="mt-1 text-xs text-rose-700">{errors.review}</p>}
      </section>
    </>
  );
}

/**
 * Full review create/edit form for an existing drink.
 */
export function ReviewForm(
  {
    action,
    cancelHref,
    drinkName,
    shopName,
    milkApplicable,
    values,
    errors,
    conflict,
    missingName,
    fromLastVisit,
    existingPhotos = [],
    stripPhotoMetadata = true,
    submitLabel,
  }: {
    action: string;
    cancelHref: string;
    drinkName: string;
    shopName: string;
    milkApplicable: boolean;
    values: ReviewInput;
    errors: FieldErrors;
    conflict?: { reviewId: number; visitedAt: string; editHref: string };
    missingName?: boolean;
    fromLastVisit?: boolean;
    existingPhotos?: ReviewPhoto[];
    stripPhotoMetadata?: boolean;
    submitLabel: string;
  },
) {
  const moderationError = errors.moderation;
  const fieldErrorCount = Object.keys(errors).filter((k) => k !== "moderation").length;

  return (
    <form method="post" action={action} enctype="multipart/form-data" class="space-y-6">
      <p class="text-sm text-neutral-600">
        Scoring <strong class="text-neutral-900">{drinkName}</strong> at{" "}
        <strong class="text-neutral-900">{shopName}</strong>.
      </p>

      {moderationError && (
        <div
          role="alert"
          class="rounded-lg border border-amber-300 bg-amber-50 p-3.5 text-sm text-amber-950"
        >
          <p class="font-semibold">Submission paused by automated moderation</p>
          <p class="mt-1">{moderationError}</p>
        </div>
      )}

      {fieldErrorCount > 0 && (
        <div role="alert" class="rounded border border-rose-300 bg-rose-50 p-3 text-sm text-rose-900">
          <p class="font-medium">
            {fieldErrorCount === 1
              ? "One thing needs fixing."
              : `${fieldErrorCount} things need fixing.`}
          </p>
          <p class="mt-0.5">Your answers are still below — nothing was lost.</p>
        </div>
      )}

      {conflict && (
        <div class="rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <p class="font-medium">
            You already reviewed this exact build on {conflict.visitedAt}.
          </p>
          <p class="mt-1">
            <a href={conflict.editHref} class="underline">
              Edit your existing review
            </a>
            , change the order build, or pick a different date.
          </p>
        </div>
      )}

      {missingName && (
        <div class="rounded border border-neutral-300 bg-white p-3 text-sm">
          Your account has no display name yet, so this review will show as “Anonymous”.{" "}
          <a href="/account" class="underline">Add one on your account page</a>.
        </div>
      )}

      {fromLastVisit && (
        <p class="rounded border border-neutral-200 bg-neutral-100 p-3 text-sm text-neutral-700">
          Pre-filled from your previous review of this drink — tweak anything that changed today.
        </p>
      )}

      <ReviewFields
        values={values}
        errors={errors}
        milkApplicable={milkApplicable}
        existingPhotos={existingPhotos}
        stripPhotoMetadata={stripPhotoMetadata}
      />

      <div class="flex items-center gap-3">
        <button
          type="submit"
          class="rounded bg-neutral-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-neutral-700"
        >
          {submitLabel}
        </button>
        <a
          href={cancelHref}
          class="rounded border border-neutral-300 bg-white px-4 py-2.5 text-sm text-neutral-700 hover:bg-neutral-50"
        >
          Cancel
        </a>
      </div>
    </form>
  );
}
