import { Hono } from "hono";
import { getViewer, signInPath } from "../auth/session.ts";
import { AddShopForm } from "../components/AddShopForm.tsx";
import { OrderSelector } from "../components/OrderSelector.tsx";
import { averageFromSnapshot, HistogramGrid } from "../components/HistogramGrid.tsx";
import { Layout } from "../components/Layout.tsx";
import { PriceHistorySection } from "../components/PriceHistorySection.tsx";
import { ReviewCard } from "../components/ReviewCard.tsx";
import {
  createOrFindShopAndDrink,
  emptyNewShopInput,
  validateNewShopAndReview,
} from "../db/add-shop.ts";
import { formatCityLabel, formatLocationLabel } from "../db/cities.ts";
import { recordModerationLog } from "../db/moderation.ts";
import {
  type CompareScope,
  findReviewByVisit,
  getDrinkPage,
  getShopBySlug,
  listDrinksForShop,
  listShops,
} from "../db/queries.ts";
import { insertReview } from "../db/reviews.ts";
import { getActiveCity, getCities, setCityCookie } from "../lib/city-context.ts";
import { formatDate } from "../lib/dates.ts";
import { drinkSizeLabel, formatOrderLabel } from "../lib/drink-config.ts";
import { getDrinkTypeMeta } from "../lib/drink-types.ts";
import { formatAverage, formatPrice, pluralize, scoreChipClass } from "../lib/format.ts";
import { moderateContent } from "../lib/moderation.ts";
import {
  deleteR2Objects,
  extractPhotoFiles,
  parseStripPhotoMetadata,
  uploadReviewPhotos,
  validatePhotoUploads,
} from "../lib/photos.ts";
import type { AppEnv } from "../types.ts";

export const shopRoutes = new Hono<AppEnv>();

// ---- Add a shop + drink + first drink order review in one step --------------

shopRoutes.get("/shops/new", async (c) => {
  const viewer = getViewer(c);
  if (!viewer) {
    const query = new URL(c.req.url).search;
    return c.redirect(signInPath(`/shops/new${query}`));
  }

  const activeCity = getActiveCity(c);
  const cities = getCities(c);
  const prefillSlug = c.req.query("shop")?.trim();
  const requestedCitySlug = c.req.query("city")?.trim().toLowerCase();

  const [existingShops, prefillShop] = await Promise.all([
    listShops(c.env.DB),
    prefillSlug ? getShopBySlug(c.env.DB, prefillSlug) : Promise.resolve(null),
  ]);

  const requestedCity = requestedCitySlug
    ? cities.find((city) => city.slug === requestedCitySlug) ?? null
    : null;
  const defaultCityLabel = prefillShop
    ? formatCityLabel({ name: prefillShop.cityName, region: prefillShop.cityRegion })
    : requestedCity
    ? formatCityLabel(requestedCity)
    : activeCity
    ? formatCityLabel(activeCity)
    : "San Francisco, CA";

  const values = emptyNewShopInput(
    prefillShop
      ? {
        shopName: prefillShop.name,
        city: defaultCityLabel,
        address: prefillShop.address,
        neighborhood: prefillShop.neighborhood,
      }
      : { city: defaultCityLabel },
  );

  const breadcrumbCity = prefillShop
    ? { name: prefillShop.cityName, slug: prefillShop.citySlug }
    : requestedCity ?? activeCity;
  const cancelHref = prefillShop
    ? `/${prefillShop.slug}`
    : breadcrumbCity
    ? `/cities/${breadcrumbCity.slug}`
    : "/";

  return c.html(
    <Layout
      title="Add a shop & score a drink"
      viewer={viewer}
      currentPath="/shops/new"
      activeCity={activeCity}
      cities={cities}
    >
      <div class="mx-auto max-w-2xl">
        <nav class="mb-4 text-sm text-neutral-500">
          {breadcrumbCity
            ? <a href={`/cities/${breadcrumbCity.slug}`} class="hover:underline">{breadcrumbCity.name}</a>
            : <a href="/" class="hover:underline">Shops</a>}
          {prefillShop && (
            <>
              {" "}/ <a href={`/${prefillShop.slug}`} class="hover:underline">{prefillShop.name}</a>
            </>
          )}{" "}
          / Add &amp; score
        </nav>

        <h1 class="text-2xl font-bold tracking-tight">
          {prefillShop ? `Add a drink at ${prefillShop.name}` : "Add a boba shop & score a drink"}
        </h1>
        <p class="mt-1 text-sm text-neutral-600">
          Enter an existing shop to add a new drink to its menu, or add a brand-new shop and city.
        </p>

        <div class="mt-6">
          <AddShopForm
            values={values}
            errors={{}}
            existingShops={existingShops}
            existingCities={cities}
            missingName={!viewer.name?.trim()}
            cancelHref={cancelHref}
          />
        </div>
      </div>
    </Layout>,
  );
});

shopRoutes.post("/shops/new", async (c) => {
  const viewer = getViewer(c);
  if (!viewer) return c.redirect(signInPath("/shops/new"));

  const activeCity = getActiveCity(c);
  const cities = getCities(c);
  const form = await c.req.formData();
  const validation = validateNewShopAndReview(form);
  const photoFiles = extractPhotoFiles(form);
  const stripPhotoMetadata = parseStripPhotoMetadata(form);
  const photoCheck = await validatePhotoUploads(photoFiles, 0, {
    stripMetadata: stripPhotoMetadata,
  });

  if (!photoCheck.ok) {
    validation.errors.photos = photoCheck.error;
    validation.ok = false;
  }

  if (!validation.ok || !photoCheck.ok) {
    const existingShops = await listShops(c.env.DB);
    return c.html(
      <Layout
        title="Add a shop & score a drink"
        viewer={viewer}
        currentPath="/shops/new"
        activeCity={activeCity}
        cities={cities}
      >
        <div class="mx-auto max-w-2xl">
          <nav class="mb-4 text-sm text-neutral-500">
            <a href="/" class="hover:underline">Shops</a> / Add &amp; score
          </nav>
          <h1 class="text-2xl font-bold tracking-tight">Add a boba shop &amp; score a drink</h1>
          <div class="mt-6">
            <AddShopForm
              values={validation.input}
              errors={validation.errors}
              existingShops={existingShops}
              existingCities={cities}
              missingName={!viewer.name?.trim()}
              stripPhotoMetadata={stripPhotoMetadata}
            />
          </div>
        </div>
      </Layout>,
      422,
    );
  }

  const reviewInput = validation.input.review;
  const orderLabel = reviewInput.sweetnessPct !== null && reviewInput.milkType !== ""
    ? formatOrderLabel(reviewInput.sweetnessPct, reviewInput.milkType, reviewInput.toppings)
    : reviewInput.configKey;

  const moderation = await moderateContent(c.env, {
    contentType: "shop_submission",
    action: "create",
    userId: viewer.id,
    context: {
      drinkType: validation.input.drinkType || null,
      order: orderLabel,
      overallRating: reviewInput.ratings.overall ?? null,
    },
    fields: {
      shopName: validation.input.shopName,
      city: validation.input.city,
      neighborhood: validation.input.neighborhood,
      address: validation.input.address,
      drinkName: validation.input.drinkName,
      drinkDescription: validation.input.drinkDescription,
      customToppings: reviewInput.customToppings,
      review: reviewInput.review,
    },
    photos: photoCheck.photos,
  });

  if (moderation.decision === "block") {
    await recordModerationLog(c.env.DB, moderation);
    validation.errors.moderation = moderation.userMessage ??
      "We couldn't submit this shop right now. Please revise your submission and try again.";
    const existingShops = await listShops(c.env.DB);
    return c.html(
      <Layout
        title="Add a shop & score a drink"
        viewer={viewer}
        currentPath="/shops/new"
        activeCity={activeCity}
        cities={cities}
      >
        <div class="mx-auto max-w-2xl">
          <nav class="mb-4 text-sm text-neutral-500">
            <a href="/" class="hover:underline">Shops</a> / Add &amp; score
          </nav>
          <h1 class="text-2xl font-bold tracking-tight">Add a boba shop &amp; score a drink</h1>
          <div class="mt-6">
            <AddShopForm
              values={validation.input}
              errors={validation.errors}
              existingShops={existingShops}
              existingCities={cities}
              missingName={!viewer.name?.trim()}
              stripPhotoMetadata={stripPhotoMetadata}
            />
          </div>
        </div>
      </Layout>,
      422,
    );
  }

  const resolved = await createOrFindShopAndDrink(c.env.DB, validation.input);
  const basePath = `/${resolved.shopSlug}/${resolved.drinkSlug}`;

  const existingVisit = await findReviewByVisit(
    c.env.DB,
    resolved.drinkId,
    validation.input.review.configKey,
    viewer.id,
    validation.input.review.visitedAt,
  );
  if (existingVisit) {
    const existingShops = await listShops(c.env.DB);
    return c.html(
      <Layout
        title="Add a shop & score a drink"
        viewer={viewer}
        currentPath="/shops/new"
        activeCity={activeCity}
        cities={cities}
      >
        <div class="mx-auto max-w-2xl">
          <nav class="mb-4 text-sm text-neutral-500">
            <a href={`/cities/${resolved.citySlug}`} class="hover:underline">{resolved.cityName}</a>
            {" "}/ Add &amp; score
          </nav>
          <h1 class="text-2xl font-bold tracking-tight">Add a boba shop &amp; score a drink</h1>
          <div class="mt-6">
            <AddShopForm
              values={validation.input}
              errors={{}}
              existingShops={existingShops}
              existingCities={cities}
              conflict={{
                visitedAt: formatDate(validation.input.review.visitedAt),
                editHref: `${basePath}/reviews/${existingVisit.id}/edit`,
              }}
              missingName={!viewer.name?.trim()}
              stripPhotoMetadata={stripPhotoMetadata}
            />
          </div>
        </div>
      </Layout>,
      409,
    );
  }

  const uploaded = await uploadReviewPhotos(c.env.PHOTOS, photoCheck.photos, 0);
  let reviewId: number | null = null;
  try {
    reviewId = await insertReview(
      c.env.DB,
      resolved.drinkId,
      resolved.shopId,
      viewer.id,
      validation.input.review,
      uploaded,
    );
  } catch (err) {
    await deleteR2Objects(c.env.PHOTOS, uploaded.map((p) => p.r2Key));
    throw err;
  }

  await recordModerationLog(c.env.DB, moderation, {
    contentId: reviewId,
    parentId: resolved.drinkId,
  });

  setCityCookie(c, resolved.citySlug);
  return c.redirect(
    `${basePath}?config=${encodeURIComponent(validation.input.review.configKey)}`,
  );
});

// ---- Shop page (`/:shopSlug`) -----------------------------------------------

shopRoutes.get("/:shopSlug", async (c) => {
  const shop = await getShopBySlug(c.env.DB, c.req.param("shopSlug"));
  if (!shop) return c.notFound();

  const viewer = getViewer(c);
  const drinks = await listDrinksForShop(c.env.DB, shop.id);
  const locationLabel = formatLocationLabel(shop.neighborhood, shop.cityName);
  const addDrinkHref = `/shops/new?shop=${encodeURIComponent(shop.slug)}`;

  return c.html(
    <Layout
      title={shop.name}
      viewer={viewer}
      currentPath={`/${shop.slug}`}
      activeCity={getActiveCity(c)}
      cities={getCities(c)}
    >
      <nav class="mb-4 text-sm text-neutral-500">
        <a href={`/cities/${shop.citySlug}`} class="hover:underline">{shop.cityName}</a> /{" "}
        {shop.name}
      </nav>

      <header class="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 class="text-3xl font-bold tracking-tight">{shop.name}</h1>
          {locationLabel && <p class="mt-1 text-sm text-neutral-600">{locationLabel}</p>}
          {shop.address && <p class="text-xs text-neutral-500">{shop.address}</p>}
        </div>
        <a
          href={viewer ? addDrinkHref : signInPath(addDrinkHref)}
          class="rounded bg-neutral-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-neutral-700"
        >
          + Add a drink at {shop.name}
        </a>
      </header>

      {drinks.length === 0
        ? (
          <div class="rounded-lg border border-dashed border-neutral-300 bg-white p-6 text-sm text-neutral-600">
            No drinks listed here yet.{" "}
            <a
              href={viewer ? addDrinkHref : signInPath(addDrinkHref)}
              class="font-medium text-neutral-900 underline"
            >
              Add the first drink and score it
            </a>
            .
          </div>
        )
        : (
          <ul class="grid gap-3 sm:grid-cols-2">
            {drinks.map((drink) => {
              const typeMeta = getDrinkTypeMeta(drink.drinkType);
              const sizeLabel = drinkSizeLabel(drink.latestDrinkSize);
              return (
                <li
                  key={drink.id}
                  class="rounded-lg border border-neutral-200 bg-white p-4 transition hover:border-neutral-400"
                >
                  <div class="flex items-start justify-between gap-2">
                    <a
                      href={`/${shop.slug}/${drink.slug}`}
                      class="text-lg font-semibold hover:underline"
                    >
                      {drink.name}
                    </a>
                    {drink.averageOverall != null && (
                      <span
                        class={`shrink-0 rounded px-2 py-0.5 text-xs font-semibold tabular-nums ${
                          scoreChipClass(drink.averageOverall)
                        }`}
                      >
                        {formatAverage(drink.averageOverall)}
                      </span>
                    )}
                  </div>

                  <div class="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
                    <span
                      class={`rounded-full border px-2 py-0.5 font-medium ${typeMeta.badgeClass}`}
                    >
                      {typeMeta.shortLabel}
                    </span>
                    {!drink.milkApplicable && (
                      <span class="rounded-full border border-neutral-200 bg-neutral-50 px-2 py-0.5 text-neutral-600">
                        Non-milk
                      </span>
                    )}
                  </div>

                  {drink.description && (
                    <p class="mt-2 text-sm text-neutral-600">{drink.description}</p>
                  )}

                  <p class="mt-3 text-xs text-neutral-500">
                    {drink.reviewCount === 0
                      ? "No ratings yet"
                      : `${pluralize(drink.orderCount, "order")} · ${
                        pluralize(drink.reviewCount, "review")
                      }`}
                    {drink.latestPriceCents != null &&
                      ` · ${formatPrice(drink.latestPriceCents)}${sizeLabel ? ` (${sizeLabel})` : ""}`}
                  </p>
                </li>
              );
            })}
          </ul>
        )}
    </Layout>,
  );
});

// ---- Drink page (`/:shopSlug/:drinkSlug`) -----------------------------------

shopRoutes.get("/:shopSlug/:drinkSlug", async (c) => {
  const viewer = getViewer(c);
  const rawLimit = Number(c.req.query("limit") ?? 25);
  const limit = Number.isFinite(rawLimit) ? Math.max(10, Math.min(rawLimit, 100)) : 25;
  const compareScope: CompareScope = c.req.query("compare") === "all" ? "all" : "city";
  const requestedConfig = c.req.query("config") ?? null;

  const data = await getDrinkPage(
    c.env.DB,
    c.req.param("shopSlug"),
    c.req.param("drinkSlug"),
    {
      configKey: requestedConfig,
      viewerId: viewer?.id ?? null,
      limit,
      compareScope,
    },
  );
  if (!data) return c.notFound();

  const {
    shop,
    drink,
    orders,
    activeOrder,
    snapshot,
    reviews,
    totalReviewsForOrder,
    priceHistory,
    latestPrice,
    shopComparisons,
    hasOtherCities,
    viewerHasPriorReview,
  } = data;

  const basePath = `/${shop.slug}/${drink.slug}`;
  const typeMeta = getDrinkTypeMeta(drink.drinkType);
  const activeOverall = snapshot ? averageFromSnapshot(snapshot) : null;
  const newReviewForActiveOrder = activeOrder
    ? `${basePath}/reviews/new?config=${encodeURIComponent(activeOrder.configKey)}`
    : `${basePath}/reviews/new`;
  const newReviewBlank = `${basePath}/reviews/new`;
  const fromLastHref = activeOrder
    ? `${basePath}/reviews/new?from=last&config=${encodeURIComponent(activeOrder.configKey)}`
    : `${basePath}/reviews/new?from=last`;

  return c.html(
    <Layout
      title={`${drink.name} · ${shop.name}`}
      viewer={viewer}
      currentPath={basePath}
      activeCity={getActiveCity(c)}
      cities={getCities(c)}
    >
      <nav class="mb-4 text-sm text-neutral-500">
        <a href={`/cities/${shop.citySlug}`} class="hover:underline">{shop.cityName}</a> /{" "}
        <a href={`/${shop.slug}`} class="hover:underline">{shop.name}</a> / {drink.name}
      </nav>

      <header class="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div class="flex flex-wrap items-center gap-2">
            <h1 class="text-3xl font-bold tracking-tight">{drink.name}</h1>
            <span
              class={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${typeMeta.badgeClass}`}
            >
              {typeMeta.label}
            </span>
          </div>
          <p class="mt-1 text-sm text-neutral-600">
            at <a href={`/${shop.slug}`} class="font-medium underline">{shop.name}</a>
            {shop.neighborhood ? ` · ${shop.neighborhood}` : ""}
          </p>
          {drink.description && <p class="mt-2 max-w-2xl text-sm text-neutral-700">{drink.description}</p>}
        </div>

        <div class="flex flex-wrap items-center gap-2">
          {activeOverall != null && (
            <span
              class={`rounded-lg px-3 py-1.5 text-lg font-bold tabular-nums ${
                scoreChipClass(activeOverall)
              }`}
            >
              {formatAverage(activeOverall)} / 10
            </span>
          )}
          <a
            href={viewer ? newReviewForActiveOrder : signInPath(newReviewForActiveOrder)}
            class="rounded bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-700"
          >
            {activeOrder ? "Review this order" : "Write first review"}
          </a>
          {viewer && viewerHasPriorReview && (
            <a
              href={fromLastHref}
              class="rounded border border-neutral-300 bg-white px-3 py-2 text-xs font-medium text-neutral-700 hover:bg-neutral-50"
            >
              Pre-fill from last visit
            </a>
          )}
        </div>
      </header>

      <div class="space-y-6">
        {orders.length > 0 && (
          <OrderSelector
            orders={orders}
            activeOrder={activeOrder}
            basePath={basePath}
            compareScope={compareScope}
            reviewThisHref={viewer ? newReviewForActiveOrder : signInPath(newReviewForActiveOrder)}
            reviewOtherHref={viewer ? newReviewBlank : signInPath(newReviewBlank)}
          />
        )}

        {snapshot && activeOrder
          ? (
            <HistogramGrid
              snapshot={snapshot}
              drink={drink}
              shop={shop}
              activeOrder={activeOrder}
              shopComparisons={shopComparisons}
              compareScope={compareScope}
              hasOtherCities={hasOtherCities}
              basePath={basePath}
            />
          )
          : (
            <section class="rounded-xl border border-dashed border-neutral-300 bg-white p-8 text-center">
              <p class="text-base font-semibold text-neutral-900">No ratings yet for {drink.name}</p>
              <p class="mt-1 text-sm text-neutral-600">
                Be the first to log your exact sweetness %, milk type, toppings, and 9-dimension
                scores.
              </p>
              <a
                href={viewer ? newReviewBlank : signInPath(newReviewBlank)}
                class="mt-4 inline-block rounded bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-700"
              >
                Write the first review
              </a>
            </section>
          )}

        <PriceHistorySection
          priceHistory={priceHistory}
          latestPrice={latestPrice}
          drinkName={drink.name}
        />

        {/* Reviews strictly for the active drink order */}
        {activeOrder && (
          <section aria-labelledby="reviews-heading" class="space-y-4">
            <div class="flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="reviews-heading" class="text-xl font-semibold">
                Reviews for{" "}
                <span class="text-neutral-700">
                  {formatOrderLabel(
                    activeOrder.sweetnessPct,
                    activeOrder.milkType,
                    activeOrder.toppings,
                  )}
                </span>{" "}
                ({totalReviewsForOrder})
              </h2>
            </div>

            <div class="space-y-4">
              {reviews.map((review) => (
                <ReviewCard
                  key={review.id}
                  review={review}
                  isOwn={Boolean(viewer && viewer.id === review.userId)}
                  editPath={`${basePath}/reviews/${review.id}/edit`}
                  deletePath={`${basePath}/reviews/${review.id}/delete`}
                />
              ))}
            </div>

            {totalReviewsForOrder > reviews.length && limit < 100 && (
              <div class="pt-2 text-center">
                <a
                  href={`${basePath}?config=${encodeURIComponent(activeOrder.configKey)}&limit=${
                    Math.min(100, limit + 25)
                  }`}
                  class="inline-block rounded border border-neutral-300 bg-white px-4 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-50"
                >
                  Show more reviews
                </a>
              </div>
            )}
          </section>
        )}
      </div>
    </Layout>,
  );
});
