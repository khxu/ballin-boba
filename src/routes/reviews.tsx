import { Hono, type Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { getViewer, signInPath, type Viewer } from "../auth/session.ts";
import { Layout } from "../components/Layout.tsx";
import { ReviewForm } from "../components/ReviewForm.tsx";
import { recordModerationLog } from "../db/moderation.ts";
import {
  findReviewByVisit,
  getDrinkPage,
  getLatestReviewByUser,
  getReviewForEdit,
} from "../db/queries.ts";
import { deleteReview, insertReview, updateReview } from "../db/reviews.ts";
import { getActiveCity, getCities } from "../lib/city-context.ts";
import { formatDate, todayInAppZone } from "../lib/dates.ts";
import {
  formatOrderLabel,
  parseConfigKey,
  splitKnownAndCustomToppings,
} from "../lib/drink-config.ts";
import { moderateContent } from "../lib/moderation.ts";
import {
  deleteR2Objects,
  extractPhotoFiles,
  parseStripPhotoMetadata,
  type ReviewPhoto,
  uploadReviewPhotos,
  validatePhotoUploads,
} from "../lib/photos.ts";
import type { FieldErrors, ReviewInput } from "../lib/validation.ts";
import { reviewToInput, validateReview } from "../lib/validation.ts";
import type { AppEnv } from "../types.ts";

/**
 * Review a visit: create, edit, and delete (with segregated drink order config and
 * up to 4 R2-backed review photos).
 */

export const reviewRoutes = new Hono<AppEnv>();

interface DrinkContext {
  drinkId: number;
  shopId: number;
  basePath: string;
  drinkName: string;
  milkApplicable: boolean;
  shopName: string;
  shopSlug: string;
  cityName: string;
  citySlug: string;
}

async function drinkContext(
  db: D1Database,
  shopSlug: string,
  drinkSlug: string,
): Promise<DrinkContext | null> {
  const data = await getDrinkPage(db, shopSlug, drinkSlug, { limit: 0 });
  if (!data) return null;
  return {
    drinkId: data.drink.id,
    shopId: data.shop.id,
    basePath: `/${data.shop.slug}/${data.drink.slug}`,
    drinkName: data.drink.name,
    milkApplicable: data.drink.milkApplicable,
    shopName: data.shop.name,
    shopSlug: data.shop.slug,
    cityName: data.shop.cityName,
    citySlug: data.shop.citySlug,
  };
}

function emptyInput(milkApplicable: boolean, rawConfig?: string | null): ReviewInput {
  const parsedConfig = parseConfigKey(rawConfig);
  const toppingSplit = parsedConfig
    ? splitKnownAndCustomToppings(parsedConfig.toppings)
    : { selected: [], customText: "" };

  return {
    visitedAt: todayInAppZone(),
    sweetnessPct: parsedConfig?.sweetnessPct ?? null,
    milkType: parsedConfig?.milkType ?? (milkApplicable ? "" : "none"),
    selectedToppings: toppingSplit.selected,
    customToppings: toppingSplit.customText,
    toppings: parsedConfig?.toppings ?? [],
    configKey: parsedConfig?.configKey ?? "",
    iceLevel: "",
    drinkSize: "",
    price: "",
    priceCents: null,
    review: null,
    ratings: {},
  };
}

function renderForm(
  c: Context<AppEnv>,
  viewer: Viewer,
  drink: DrinkContext,
  options: {
    action: string;
    cancelHref: string;
    values: ReviewInput;
    errors: FieldErrors;
    conflict?: { reviewId: number; visitedAt: string; editHref: string };
    missingName?: boolean;
    fromLastVisit?: boolean;
    existingPhotos?: ReviewPhoto[];
    stripPhotoMetadata?: boolean;
    submitLabel: string;
    status?: ContentfulStatusCode;
    title: string;
  },
) {
  return c.html(
    <Layout
      title={options.title}
      viewer={viewer}
      currentPath={c.req.path}
      activeCity={getActiveCity(c)}
      cities={getCities(c)}
    >
      <div class="mx-auto max-w-2xl">
        <nav class="mb-4 text-sm text-neutral-500">
          <a href={`/cities/${drink.citySlug}`} class="hover:underline">{drink.cityName}</a> /{" "}
          <a href={`/${drink.shopSlug}`} class="hover:underline">{drink.shopName}</a> /{" "}
          <a href={drink.basePath} class="hover:underline">{drink.drinkName}</a> / {options.title}
        </nav>
        <h1 class="mb-4 text-2xl font-bold">{options.title}</h1>
        <ReviewForm
          action={options.action}
          cancelHref={options.cancelHref}
          drinkName={drink.drinkName}
          shopName={drink.shopName}
          milkApplicable={drink.milkApplicable}
          values={options.values}
          errors={options.errors}
          conflict={options.conflict}
          missingName={options.missingName}
          fromLastVisit={options.fromLastVisit}
          existingPhotos={options.existingPhotos}
          stripPhotoMetadata={options.stripPhotoMetadata}
          submitLabel={options.submitLabel}
        />
      </div>
    </Layout>,
    options.status,
  );
}

// ---- Create review ----------------------------------------------------------

reviewRoutes.get("/:shopSlug/:drinkSlug/reviews/new", async (c) => {
  const viewer = getViewer(c);
  if (!viewer) {
    const query = new URL(c.req.url).search;
    return c.redirect(signInPath(`${c.req.path}${query}`));
  }

  const drink = await drinkContext(c.env.DB, c.req.param("shopSlug"), c.req.param("drinkSlug"));
  if (!drink) return c.notFound();

  const rawConfig = c.req.query("config") ?? null;
  const fromLastVisit = c.req.query("from") === "last";
  let values = emptyInput(drink.milkApplicable, rawConfig);
  let loadedFromLast = false;

  if (fromLastVisit) {
    const previous = await getLatestReviewByUser(c.env.DB, drink.drinkId, viewer.id, rawConfig);
    if (previous) {
      values = { ...reviewToInput(previous), visitedAt: todayInAppZone() };
      loadedFromLast = true;
    }
  }

  const cancelHref = rawConfig
    ? `${drink.basePath}?config=${encodeURIComponent(rawConfig)}`
    : drink.basePath;

  return renderForm(c, viewer, drink, {
    action: `${drink.basePath}/reviews`,
    cancelHref,
    values,
    errors: {},
    missingName: !viewer.name,
    fromLastVisit: loadedFromLast,
    submitLabel: "Publish review",
    title: "Review a visit",
  });
});

reviewRoutes.post("/:shopSlug/:drinkSlug/reviews", async (c) => {
  const viewer = getViewer(c);
  if (!viewer) return c.redirect(signInPath(c.req.path));

  const drink = await drinkContext(c.env.DB, c.req.param("shopSlug"), c.req.param("drinkSlug"));
  if (!drink) return c.notFound();

  const form = await c.req.formData();
  const { ok, input, errors } = validateReview(form, { milkApplicable: drink.milkApplicable });

  const photoFiles = extractPhotoFiles(form);
  const stripPhotoMetadata = parseStripPhotoMetadata(form);
  const photoCheck = await validatePhotoUploads(photoFiles, 0, {
    stripMetadata: stripPhotoMetadata,
  });
  if (!photoCheck.ok) {
    errors.photos = photoCheck.error;
  }

  if (ok && photoCheck.ok) {
    const existing = await findReviewByVisit(
      c.env.DB,
      drink.drinkId,
      input.configKey,
      viewer.id,
      input.visitedAt,
    );
    if (existing) {
      return renderForm(c, viewer, drink, {
        action: `${drink.basePath}/reviews`,
        cancelHref: drink.basePath,
        values: input,
        errors: {},
        conflict: {
          reviewId: existing.id,
          visitedAt: formatDate(input.visitedAt),
          editHref: `${drink.basePath}/reviews/${existing.id}/edit`,
        },
        missingName: !viewer.name,
        stripPhotoMetadata,
        submitLabel: "Publish review",
        status: 409,
        title: "Review a visit",
      });
    }

    const orderLabel = input.sweetnessPct !== null && input.milkType !== ""
      ? formatOrderLabel(input.sweetnessPct, input.milkType, input.toppings)
      : input.configKey;

    const moderation = await moderateContent(c.env, {
      contentType: "review",
      action: "create",
      userId: viewer.id,
      context: {
        shop: drink.shopName,
        drink: drink.drinkName,
        order: orderLabel,
        overallRating: input.ratings.overall ?? null,
      },
      fields: {
        customToppings: input.customToppings,
        review: input.review,
      },
      photos: photoCheck.photos,
    });

    if (moderation.decision === "block") {
      await recordModerationLog(c.env.DB, moderation, { parentId: drink.drinkId });
      errors.moderation = moderation.userMessage ??
        "We couldn't publish this review right now. Please revise your submission and try again.";
      return renderForm(c, viewer, drink, {
        action: `${drink.basePath}/reviews`,
        cancelHref: drink.basePath,
        values: input,
        errors,
        missingName: !viewer.name,
        stripPhotoMetadata,
        submitLabel: "Publish review",
        status: 422,
        title: "Review a visit",
      });
    }

    const uploaded = await uploadReviewPhotos(c.env.PHOTOS, photoCheck.photos, 0);
    let reviewId: number | null = null;
    try {
      reviewId = await insertReview(
        c.env.DB,
        drink.drinkId,
        drink.shopId,
        viewer.id,
        input,
        uploaded,
      );
    } catch (err) {
      await deleteR2Objects(c.env.PHOTOS, uploaded.map((p) => p.r2Key));
      console.error("Failed to insert review", err);
      const race = await findReviewByVisit(
        c.env.DB,
        drink.drinkId,
        input.configKey,
        viewer.id,
        input.visitedAt,
      );
      return renderForm(c, viewer, drink, {
        action: `${drink.basePath}/reviews`,
        cancelHref: drink.basePath,
        values: input,
        errors: race ? {} : { visitedAt: "Could not save your review. Please try again." },
        conflict: race
          ? {
            reviewId: race.id,
            visitedAt: formatDate(input.visitedAt),
            editHref: `${drink.basePath}/reviews/${race.id}/edit`,
          }
          : undefined,
        missingName: !viewer.name,
        stripPhotoMetadata,
        submitLabel: "Publish review",
        status: race ? 409 : 500,
        title: "Review a visit",
      });
    }

    await recordModerationLog(c.env.DB, moderation, {
      contentId: reviewId,
      parentId: drink.drinkId,
    });

    return c.redirect(`${drink.basePath}?config=${encodeURIComponent(input.configKey)}`);
  }

  return renderForm(c, viewer, drink, {
    action: `${drink.basePath}/reviews`,
    cancelHref: drink.basePath,
    values: input,
    errors,
    missingName: !viewer.name,
    stripPhotoMetadata,
    submitLabel: "Publish review",
    status: 422,
    title: "Review a visit",
  });
});

// ---- Edit review ------------------------------------------------------------

reviewRoutes.get("/:shopSlug/:drinkSlug/reviews/:id/edit", async (c) => {
  const viewer = getViewer(c);
  if (!viewer) return c.redirect(signInPath(c.req.path));

  const drink = await drinkContext(c.env.DB, c.req.param("shopSlug"), c.req.param("drinkSlug"));
  if (!drink) return c.notFound();

  const reviewId = Number(c.req.param("id"));
  if (!Number.isInteger(reviewId) || reviewId <= 0) return c.notFound();

  const existing = await getReviewForEdit(c.env.DB, reviewId, drink.drinkId, viewer.id);
  if (!existing) return c.notFound();

  return renderForm(c, viewer, drink, {
    action: `${drink.basePath}/reviews/${existing.id}`,
    cancelHref: `${drink.basePath}?config=${encodeURIComponent(existing.configKey)}#review-${existing.id}`,
    values: reviewToInput(existing),
    errors: {},
    existingPhotos: existing.photos,
    submitLabel: "Save changes",
    title: "Edit review",
  });
});

reviewRoutes.post("/:shopSlug/:drinkSlug/reviews/:id", async (c) => {
  const viewer = getViewer(c);
  if (!viewer) return c.redirect(signInPath(c.req.path));

  const drink = await drinkContext(c.env.DB, c.req.param("shopSlug"), c.req.param("drinkSlug"));
  if (!drink) return c.notFound();

  const reviewId = Number(c.req.param("id"));
  if (!Number.isInteger(reviewId) || reviewId <= 0) return c.notFound();

  const existing = await getReviewForEdit(c.env.DB, reviewId, drink.drinkId, viewer.id);
  if (!existing) return c.notFound();

  const form = await c.req.formData();
  const { ok, input, errors } = validateReview(form, { milkApplicable: drink.milkApplicable });

  const removePhotoIds = form
    .getAll("removePhotoIds")
    .map((v) => Number(v))
    .filter((n) => Number.isInteger(n) && n > 0);
  const removeSet = new Set(removePhotoIds);
  const keptCount = existing.photos.filter((p) => !removeSet.has(p.id)).length;

  const photoFiles = extractPhotoFiles(form);
  const stripPhotoMetadata = parseStripPhotoMetadata(form);
  const photoCheck = await validatePhotoUploads(photoFiles, keptCount, {
    stripMetadata: stripPhotoMetadata,
  });
  if (!photoCheck.ok) {
    errors.photos = photoCheck.error;
  }

  if (ok && photoCheck.ok) {
    const conflict = await findReviewByVisit(
      c.env.DB,
      drink.drinkId,
      input.configKey,
      viewer.id,
      input.visitedAt,
      existing.id,
    );
    if (conflict) {
      return renderForm(c, viewer, drink, {
        action: `${drink.basePath}/reviews/${existing.id}`,
        cancelHref: `${drink.basePath}?config=${encodeURIComponent(existing.configKey)}`,
        values: input,
        errors: {},
        conflict: {
          reviewId: conflict.id,
          visitedAt: formatDate(input.visitedAt),
          editHref: `${drink.basePath}/reviews/${conflict.id}/edit`,
        },
        existingPhotos: existing.photos,
        stripPhotoMetadata,
        submitLabel: "Save changes",
        status: 409,
        title: "Edit review",
      });
    }

    const orderLabel = input.sweetnessPct !== null && input.milkType !== ""
      ? formatOrderLabel(input.sweetnessPct, input.milkType, input.toppings)
      : input.configKey;

    const moderation = await moderateContent(c.env, {
      contentType: "review",
      action: "update",
      userId: viewer.id,
      context: {
        shop: drink.shopName,
        drink: drink.drinkName,
        order: orderLabel,
        overallRating: input.ratings.overall ?? null,
      },
      fields: {
        customToppings: input.customToppings,
        review: input.review,
      },
      photos: photoCheck.photos,
    });

    if (moderation.decision === "block") {
      await recordModerationLog(c.env.DB, moderation, {
        contentId: existing.id,
        parentId: drink.drinkId,
      });
      errors.moderation = moderation.userMessage ??
        "We couldn't save these changes right now. Please revise your submission and try again.";
      return renderForm(c, viewer, drink, {
        action: `${drink.basePath}/reviews/${existing.id}`,
        cancelHref: `${drink.basePath}?config=${encodeURIComponent(existing.configKey)}`,
        values: input,
        errors,
        existingPhotos: existing.photos,
        stripPhotoMetadata,
        submitLabel: "Save changes",
        status: 422,
        title: "Edit review",
      });
    }

    const uploaded = await uploadReviewPhotos(c.env.PHOTOS, photoCheck.photos, keptCount);
    try {
      const result = await updateReview(
        c.env.DB,
        existing.id,
        drink.drinkId,
        viewer.id,
        existing.configKey,
        input,
        { removePhotoIds, newPhotos: uploaded },
      );
      if (!result.updated) {
        await deleteR2Objects(c.env.PHOTOS, uploaded.map((p) => p.r2Key));
        return c.notFound();
      }
      await deleteR2Objects(c.env.PHOTOS, result.removedR2Keys);
    } catch (err) {
      await deleteR2Objects(c.env.PHOTOS, uploaded.map((p) => p.r2Key));
      throw err;
    }

    await recordModerationLog(c.env.DB, moderation, {
      contentId: existing.id,
      parentId: drink.drinkId,
    });

    return c.redirect(
      `${drink.basePath}?config=${encodeURIComponent(input.configKey)}#review-${existing.id}`,
    );
  }

  return renderForm(c, viewer, drink, {
    action: `${drink.basePath}/reviews/${existing.id}`,
    cancelHref: `${drink.basePath}?config=${encodeURIComponent(existing.configKey)}`,
    values: input,
    errors,
    existingPhotos: existing.photos,
    stripPhotoMetadata,
    submitLabel: "Save changes",
    status: 422,
    title: "Edit review",
  });
});

// ---- Delete review ----------------------------------------------------------

reviewRoutes.post("/:shopSlug/:drinkSlug/reviews/:id/delete", async (c) => {
  const viewer = getViewer(c);
  if (!viewer) return c.redirect(signInPath(c.req.path));

  const drink = await drinkContext(c.env.DB, c.req.param("shopSlug"), c.req.param("drinkSlug"));
  if (!drink) return c.notFound();

  const reviewId = Number(c.req.param("id"));
  if (!Number.isInteger(reviewId) || reviewId <= 0) return c.notFound();

  const existing = await getReviewForEdit(c.env.DB, reviewId, drink.drinkId, viewer.id);
  if (!existing) return c.notFound();

  const removedR2Keys = await deleteReview(
    c.env.DB,
    existing.id,
    drink.drinkId,
    viewer.id,
    existing.configKey,
  );
  await deleteR2Objects(c.env.PHOTOS, removedR2Keys);

  return c.redirect(drink.basePath);
});
