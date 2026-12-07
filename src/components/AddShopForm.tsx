import {
  MAX_ADDRESS_LENGTH,
  MAX_DRINK_DESCRIPTION_LENGTH,
  MAX_DRINK_NAME_LENGTH,
  MAX_NEIGHBORHOOD_LENGTH,
  MAX_SHOP_NAME_LENGTH,
  type NewShopReviewInput,
} from "../db/add-shop.ts";
import { type CityWithStats, formatCityLabel } from "../db/cities.ts";
import type { ShopWithStats } from "../db/queries.ts";
import { DRINK_TYPE_ORDER, DRINK_TYPES } from "../lib/drink-types.ts";
import type { FieldErrors } from "../lib/validation.ts";
import { ReviewFields } from "./ReviewForm.tsx";

/**
 * Combined one-step form for adding a new boba shop (or selecting an existing one),
 * adding a drink, and submitting its first drink order review + photos.
 */
export function AddShopForm(
  {
    values,
    errors,
    existingShops,
    existingCities,
    conflict,
    missingName,
    stripPhotoMetadata = true,
    cancelHref = "/",
  }: {
    values: NewShopReviewInput;
    errors: FieldErrors;
    existingShops: ShopWithStats[];
    existingCities: CityWithStats[];
    conflict?: { visitedAt: string; editHref: string };
    missingName?: boolean;
    stripPhotoMetadata?: boolean;
    cancelHref?: string;
  },
) {
  const moderationError = errors.moderation;
  const fieldErrorCount = Object.keys(errors).filter((k) => k !== "moderation").length;
  const serializedShops = JSON.stringify(
    existingShops.map((s) => ({
      name: s.name,
      city: formatCityLabel({ name: s.cityName, region: s.cityRegion }),
      neighborhood: s.neighborhood ?? "",
      address: s.address ?? "",
    })),
  ).replaceAll("<", "\\u003c");

  return (
    <form
      method="post"
      action="/shops/new"
      enctype="multipart/form-data"
      data-add-shop-form="true"
      class="space-y-6"
    >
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
            You already reviewed this exact order on {conflict.visitedAt}.
          </p>
          <p class="mt-1">
            <a href={conflict.editHref} class="underline">Edit your existing review</a>, or adjust
            the drink order or visit date.
          </p>
        </div>
      )}

      {missingName && (
        <div class="rounded border border-neutral-300 bg-white p-3 text-sm">
          Your account has no display name yet, so this review will show as “Anonymous”.{" "}
          <a href="/account" class="underline">Add one on your account page</a>.
        </div>
      )}

      {/* Shop details */}
      <fieldset
        aria-labelledby="shop-details-heading"
        class="min-w-0 space-y-4 rounded-lg border border-neutral-200 bg-white p-4"
      >
        <h2 id="shop-details-heading" class="text-sm font-semibold text-neutral-900">Boba shop</h2>

        <div class="grid gap-4 sm:grid-cols-2">
          <div>
            <label for="shopName" class="block text-sm font-medium text-neutral-800">
              Shop name <span class="text-rose-700">*</span>
            </label>
            <input
              id="shopName"
              name="shopName"
              type="text"
              required
              list="existing-shops-list"
              maxlength={MAX_SHOP_NAME_LENGTH}
              value={values.shopName}
              placeholder="e.g. Chicha San Chen"
              class="mt-1 w-full rounded border border-neutral-300 px-2.5 py-1.5 text-sm"
            />
            <datalist id="existing-shops-list">
              {existingShops.map((s) => <option key={s.id} value={s.name} />)}
            </datalist>
            {errors.shopName && <p class="mt-1 text-xs text-rose-700">{errors.shopName}</p>}
          </div>

          <div>
            <label for="city" class="block text-sm font-medium text-neutral-800">
              City <span class="text-rose-700">*</span>
            </label>
            <input
              id="city"
              name="city"
              type="text"
              required
              list="existing-cities-list"
              value={values.city}
              placeholder="San Francisco, CA"
              class="mt-1 w-full rounded border border-neutral-300 px-2.5 py-1.5 text-sm"
            />
            <datalist id="existing-cities-list">
              {existingCities.map((c) => <option key={c.slug} value={formatCityLabel(c)} />)}
            </datalist>
            {errors.city && <p class="mt-1 text-xs text-rose-700">{errors.city}</p>}
          </div>
        </div>

        <div class="grid gap-4 sm:grid-cols-2">
          <div>
            <label for="neighborhood" class="block text-sm font-medium text-neutral-800">
              Neighborhood <span class="font-normal text-neutral-500">(optional)</span>
            </label>
            <input
              id="neighborhood"
              name="neighborhood"
              type="text"
              maxlength={MAX_NEIGHBORHOOD_LENGTH}
              value={values.neighborhood}
              placeholder="e.g. Inner Sunset"
              class="mt-1 w-full rounded border border-neutral-300 px-2.5 py-1.5 text-sm"
            />
            {errors.neighborhood && <p class="mt-1 text-xs text-rose-700">{errors.neighborhood}</p>}
          </div>

          <div>
            <label for="address" class="block text-sm font-medium text-neutral-800">
              Street address <span class="font-normal text-neutral-500">(optional)</span>
            </label>
            <input
              id="address"
              name="address"
              type="text"
              maxlength={MAX_ADDRESS_LENGTH}
              value={values.address}
              placeholder="123 Irving St, San Francisco, CA"
              class="mt-1 w-full rounded border border-neutral-300 px-2.5 py-1.5 text-sm"
            />
            {errors.address && <p class="mt-1 text-xs text-rose-700">{errors.address}</p>}
          </div>
        </div>
      </fieldset>

      {/* Drink details */}
      <fieldset
        aria-labelledby="drink-details-heading"
        class="min-w-0 space-y-4 rounded-lg border border-neutral-200 bg-white p-4"
      >
        <h2 id="drink-details-heading" class="text-sm font-semibold text-neutral-900">Drink</h2>

        <div>
          <label for="drinkName" class="block text-sm font-medium text-neutral-800">
            Drink name <span class="text-rose-700">*</span>
          </label>
          <input
            id="drinkName"
            name="drinkName"
            type="text"
            required
            maxlength={MAX_DRINK_NAME_LENGTH}
            value={values.drinkName}
            placeholder="e.g. Jasmine Milk Tea"
            class="mt-1 w-full rounded border border-neutral-300 px-2.5 py-1.5 text-sm"
          />
          {errors.drinkName && <p class="mt-1 text-xs text-rose-700">{errors.drinkName}</p>}
        </div>

        <div class="grid gap-4 sm:grid-cols-2">
          <div>
            <label for="drinkType" class="block text-sm font-medium text-neutral-800">
              Style <span class="font-normal text-neutral-500">(auto-detected if blank)</span>
            </label>
            <select
              id="drinkType"
              name="drinkType"
              class="mt-1 w-full rounded border border-neutral-300 bg-white px-2.5 py-1.5 text-sm"
            >
              <option value="" selected={values.drinkType === ""}>Auto-detect from name</option>
              {DRINK_TYPE_ORDER.map((key) => (
                <option key={key} value={key} selected={values.drinkType === key}>
                  {DRINK_TYPES[key].label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label for="milkApplicable" class="block text-sm font-medium text-neutral-800">
              Uses milk?
            </label>
            <select
              id="milkApplicable"
              name="milkApplicable"
              class="mt-1 w-full rounded border border-neutral-300 bg-white px-2.5 py-1.5 text-sm"
            >
              <option value="1" selected={values.milkApplicable}>
                Yes — milk type applies (milk tea, latte, etc.)
              </option>
              <option value="0" selected={!values.milkApplicable}>
                No — non-milk drink (pure tea, fruit tea)
              </option>
            </select>
          </div>
        </div>

        <div>
          <label for="drinkDescription" class="block text-sm font-medium text-neutral-800">
            Short description <span class="font-normal text-neutral-500">(optional)</span>
          </label>
          <input
            id="drinkDescription"
            name="drinkDescription"
            type="text"
            maxlength={MAX_DRINK_DESCRIPTION_LENGTH}
            value={values.drinkDescription}
            placeholder="e.g. High-mountain oolong steeped fresh to order"
            class="mt-1 w-full rounded border border-neutral-300 px-2.5 py-1.5 text-sm"
          />
          {errors.drinkDescription && (
            <p class="mt-1 text-xs text-rose-700">{errors.drinkDescription}</p>
          )}
        </div>
      </fieldset>

      {/* First review */}
      <ReviewFields
        values={values.review}
        errors={errors}
        milkApplicable={values.milkApplicable}
        stripPhotoMetadata={stripPhotoMetadata}
      />

      <div class="flex items-center gap-3">
        <button
          type="submit"
          class="rounded bg-neutral-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-neutral-700"
        >
          Add &amp; publish review
        </button>
        <a
          href={cancelHref}
          class="rounded border border-neutral-300 bg-white px-4 py-2.5 text-sm text-neutral-700 hover:bg-neutral-50"
        >
          Cancel
        </a>
      </div>

      <script
        type="application/json"
        data-existing-shops="true"
        dangerouslySetInnerHTML={{ __html: serializedShops }}
      />
      <script src="/add-shop-form.js" defer />
    </form>
  );
}
