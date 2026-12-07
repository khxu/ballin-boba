import { METRICS } from "../lib/metrics.ts";
import type { UploadedPhoto } from "../lib/photos.ts";
import type { ReviewInput } from "../lib/validation.ts";
import { snapshotStatements } from "./snapshots.ts";

/**
 * Atomic D1 writes for reviews (including R2 photo metadata and price history)
 * batched with per-build snapshot refreshes.
 */

const INSERT_SQL = `INSERT INTO DrinkReviews (
  drinkId, shopId, userId, visitedAt,
  configKey, sweetnessPct, milkType, toppingsJson,
  iceLevel, drinkSize, review,
  ${METRICS.map((m) => m.key).join(", ")}
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?${", ?".repeat(METRICS.length)})`;

const UPDATE_SQL = `UPDATE DrinkReviews SET
  visitedAt = ?,
  configKey = ?, sweetnessPct = ?, milkType = ?, toppingsJson = ?,
  iceLevel = ?, drinkSize = ?, review = ?,
  ${METRICS.map((m) => `${m.key} = ?`).join(", ")},
  updatedAt = datetime('now')
WHERE id = ? AND drinkId = ? AND userId = ?`;

const DELETE_SQL = `DELETE FROM DrinkReviews WHERE id = ? AND drinkId = ? AND userId = ?`;

const INSERT_PRICE_FROM_REVIEW_SQL = `INSERT INTO DrinkPriceHistory (
  drinkId, reviewId, userId, observedAt, priceCents, drinkSize
)
SELECT drinkId, id, userId, visitedAt, ?, ?
FROM DrinkReviews
WHERE drinkId = ? AND configKey = ? AND userId = ? AND visitedAt = ?`;

const UPSERT_PRICE_FOR_REVIEW_SQL = `INSERT INTO DrinkPriceHistory (
  drinkId, reviewId, userId, observedAt, priceCents, drinkSize
)
SELECT drinkId, id, userId, visitedAt, ?, ?
FROM DrinkReviews
WHERE id = ? AND drinkId = ? AND userId = ?
ON CONFLICT(reviewId) DO UPDATE SET
  observedAt = excluded.observedAt,
  priceCents = excluded.priceCents,
  drinkSize = excluded.drinkSize,
  updatedAt = datetime('now')`;

const DELETE_PRICE_FOR_REVIEW_SQL =
  `DELETE FROM DrinkPriceHistory WHERE reviewId = ? AND drinkId = ? AND userId = ?`;

const INSERT_PHOTO_FROM_VISIT_SQL = `INSERT INTO ReviewPhotos (
  reviewId, userId, r2Key, contentType, byteSize, position
)
SELECT id, userId, ?, ?, ?, ?
FROM DrinkReviews
WHERE drinkId = ? AND configKey = ? AND userId = ? AND visitedAt = ?`;

const INSERT_PHOTO_FOR_REVIEW_SQL = `INSERT INTO ReviewPhotos (
  reviewId, userId, r2Key, contentType, byteSize, position
)
SELECT id, userId, ?, ?, ?, ?
FROM DrinkReviews
WHERE id = ? AND drinkId = ? AND userId = ?`;

function ratingValues(input: ReviewInput): (number | null)[] {
  return METRICS.map((m) => input.ratings[m.key] ?? null);
}

export async function insertReview(
  db: D1Database,
  drinkId: number,
  shopId: number,
  userId: string,
  input: ReviewInput,
  photos: UploadedPhoto[] = [],
): Promise<number | null> {
  const toppingsJson = JSON.stringify(input.toppings);
  const iceLevel = input.iceLevel || null;
  const drinkSize = input.drinkSize || null;

  const statements: D1PreparedStatement[] = [
    db
      .prepare(INSERT_SQL)
      .bind(
        drinkId,
        shopId,
        userId,
        input.visitedAt,
        input.configKey,
        input.sweetnessPct,
        input.milkType,
        toppingsJson,
        iceLevel,
        drinkSize,
        input.review,
        ...ratingValues(input),
      ),
  ];

  if (input.priceCents !== null) {
    statements.push(
      db
        .prepare(INSERT_PRICE_FROM_REVIEW_SQL)
        .bind(
          input.priceCents,
          drinkSize,
          drinkId,
          input.configKey,
          userId,
          input.visitedAt,
        ),
    );
  }

  for (const photo of photos) {
    statements.push(
      db
        .prepare(INSERT_PHOTO_FROM_VISIT_SQL)
        .bind(
          photo.r2Key,
          photo.contentType,
          photo.byteSize,
          photo.position,
          drinkId,
          input.configKey,
          userId,
          input.visitedAt,
        ),
    );
  }

  statements.push(...snapshotStatements(db, drinkId, input.configKey));
  const results = await db.batch(statements);
  const reviewId = Number(results[0]?.meta?.last_row_id ?? 0);
  return reviewId > 0 ? reviewId : null;
}

/**
 * Updates a review, its photos, and price observation. If `configKey` changed,
 * atomically refreshes both the previous build and the new build snapshots.
 */
export async function updateReview(
  db: D1Database,
  id: number,
  drinkId: number,
  userId: string,
  previousConfigKey: string,
  input: ReviewInput,
  photoChanges: {
    removePhotoIds?: number[];
    newPhotos?: UploadedPhoto[];
  } = {},
): Promise<{ updated: boolean; removedR2Keys: string[] }> {
  const removeIds = (photoChanges.removePhotoIds ?? []).filter((n) => Number.isInteger(n) && n > 0);
  const newPhotos = photoChanges.newPhotos ?? [];

  const existingResult = await db
    .prepare(
      `SELECT id, r2Key FROM ReviewPhotos WHERE reviewId = ? AND userId = ? ORDER BY position ASC, id ASC`,
    )
    .bind(id, userId)
    .all<{ id: number; r2Key: string }>();

  const removeSet = new Set(removeIds);
  const keptPhotos: { id: number; r2Key: string }[] = [];
  const removedPhotos: { id: number; r2Key: string }[] = [];
  for (const row of existingResult.results) {
    const photoId = Number(row.id);
    if (removeSet.has(photoId)) {
      removedPhotos.push({ id: photoId, r2Key: String(row.r2Key) });
    } else {
      keptPhotos.push({ id: photoId, r2Key: String(row.r2Key) });
    }
  }

  const toppingsJson = JSON.stringify(input.toppings);
  const iceLevel = input.iceLevel || null;
  const drinkSize = input.drinkSize || null;

  const priceStatement = input.priceCents !== null
    ? db
      .prepare(UPSERT_PRICE_FOR_REVIEW_SQL)
      .bind(input.priceCents, drinkSize, id, drinkId, userId)
    : db.prepare(DELETE_PRICE_FOR_REVIEW_SQL).bind(id, drinkId, userId);

  const statements: D1PreparedStatement[] = [
    db
      .prepare(UPDATE_SQL)
      .bind(
        input.visitedAt,
        input.configKey,
        input.sweetnessPct,
        input.milkType,
        toppingsJson,
        iceLevel,
        drinkSize,
        input.review,
        ...ratingValues(input),
        id,
        drinkId,
        userId,
      ),
    priceStatement,
  ];

  for (const removed of removedPhotos) {
    statements.push(
      db.prepare(`DELETE FROM ReviewPhotos WHERE id = ? AND reviewId = ? AND userId = ?`).bind(
        removed.id,
        id,
        userId,
      ),
    );
  }

  keptPhotos.forEach((kept, index) => {
    statements.push(
      db
        .prepare(`UPDATE ReviewPhotos SET position = ? WHERE id = ? AND reviewId = ? AND userId = ?`)
        .bind(index, kept.id, id, userId),
    );
  });

  newPhotos.forEach((photo, index) => {
    statements.push(
      db
        .prepare(INSERT_PHOTO_FOR_REVIEW_SQL)
        .bind(
          photo.r2Key,
          photo.contentType,
          photo.byteSize,
          keptPhotos.length + index,
          id,
          drinkId,
          userId,
        ),
    );
  });

  statements.push(...snapshotStatements(db, drinkId, input.configKey));
  if (previousConfigKey && previousConfigKey !== input.configKey) {
    statements.push(...snapshotStatements(db, drinkId, previousConfigKey));
  }

  const results = await db.batch(statements);
  const updated = Number(results[0]?.meta?.changes ?? 0) > 0;
  return {
    updated,
    removedR2Keys: updated ? removedPhotos.map((p) => p.r2Key) : [],
  };
}

export async function deleteReview(
  db: D1Database,
  id: number,
  drinkId: number,
  userId: string,
  configKey: string,
): Promise<string[]> {
  const existingPhotos = await db
    .prepare(`SELECT r2Key FROM ReviewPhotos WHERE reviewId = ? AND userId = ?`)
    .bind(id, userId)
    .all<{ r2Key: string }>();

  const results = await db.batch([
    db.prepare(`DELETE FROM ReviewPhotos WHERE reviewId = ? AND userId = ?`).bind(id, userId),
    db.prepare(DELETE_PRICE_FOR_REVIEW_SQL).bind(id, drinkId, userId),
    db.prepare(DELETE_SQL).bind(id, drinkId, userId),
    ...snapshotStatements(db, drinkId, configKey),
  ]);

  const deletedReview = Number(results[2]?.meta?.changes ?? 0) > 0;
  return deletedReview ? existingPhotos.results.map((row) => String(row.r2Key)) : [];
}

/**
 * Admin-only review takedown (used from `/admin/moderation`). Removes the review,
 * its photos, and its price observation, then refreshes that build's histograms.
 */
export async function deleteReviewAsAdmin(
  db: D1Database,
  id: number,
): Promise<{ deleted: boolean; removedR2Keys: string[] }> {
  const review = await db
    .prepare(`SELECT id, drinkId, configKey FROM DrinkReviews WHERE id = ? LIMIT 1`)
    .bind(id)
    .first<{ id: number; drinkId: number; configKey: string }>();

  if (!review) {
    return { deleted: false, removedR2Keys: [] };
  }

  const existingPhotos = await db
    .prepare(`SELECT r2Key FROM ReviewPhotos WHERE reviewId = ?`)
    .bind(id)
    .all<{ r2Key: string }>();

  const results = await db.batch([
    db.prepare(`DELETE FROM ReviewPhotos WHERE reviewId = ?`).bind(id),
    db.prepare(`DELETE FROM DrinkPriceHistory WHERE reviewId = ?`).bind(id),
    db.prepare(`DELETE FROM DrinkReviews WHERE id = ?`).bind(id),
    ...snapshotStatements(db, Number(review.drinkId), String(review.configKey)),
  ]);

  const deleted = Number(results[2]?.meta?.changes ?? 0) > 0;
  return {
    deleted,
    removedR2Keys: deleted ? existingPhotos.results.map((row) => String(row.r2Key)) : [],
  };
}
