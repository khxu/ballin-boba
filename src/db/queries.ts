import {
  type DrinkSizeKey,
  type IceLevelKey,
  isValidDrinkSize,
  isValidIceLevel,
  isValidMilkType,
  type MilkTypeKey,
  parseToppingsJson,
} from "../lib/drink-config.ts";
import { type DrinkTypeKey, inferDrinkType, isValidDrinkType } from "../lib/drink-types.ts";
import { METRICS } from "../lib/metrics.ts";
import { photoUrlFromKey, type ReviewPhoto } from "../lib/photos.ts";
import { hydrateSnapshot, latestSnapshot, type Snapshot } from "./snapshots.ts";

export interface Shop {
  id: number;
  name: string;
  slug: string;
  cityId: number;
  cityName: string;
  citySlug: string;
  cityRegion: string | null;
  address: string | null;
  neighborhood: string | null;
  latitude: number | null;
  longitude: number | null;
}

export interface ShopWithStats extends Shop {
  drinkCount: number;
  reviewCount: number;
  averageOverall: number | null;
  minPriceCents: number | null;
  maxPriceCents: number | null;
}

export interface Drink {
  id: number;
  name: string;
  slug: string;
  description: string | null;
  drinkType: DrinkTypeKey;
  milkApplicable: boolean;
  shopId: number;
}

export interface DrinkListItem extends Drink {
  buildCount: number;
  reviewCount: number;
  averageOverall: number | null;
  latestPriceCents: number | null;
  latestDrinkSize: DrinkSizeKey | null;
  latestPriceObservedAt: string | null;
}

export interface DrinkBuildSummary {
  configKey: string;
  sweetnessPct: number;
  milkType: MilkTypeKey;
  toppings: string[];
  reviewsCount: number;
  reviewersCount: number;
  averageOverall: number | null;
  latestVisitedAt: string;
}

export interface PriceObservation {
  id: number;
  drinkId: number;
  reviewId: number | null;
  userId: string | null;
  observedAt: string;
  priceCents: number;
  drinkSize: DrinkSizeKey | null;
  createdAt: string;
  authorName: string | null;
}

export interface Review {
  id: number;
  drinkId: number;
  shopId: number;
  userId: string;
  visitedAt: string;
  configKey: string;
  sweetnessPct: number;
  milkType: MilkTypeKey;
  toppings: string[];
  toppingsJson: string;
  iceLevel: IceLevelKey | null;
  drinkSize: DrinkSizeKey | null;
  review: string | null;
  priceCents: number | null;
  createdAt: string;
  updatedAt: string;
  authorName: string | null;
  photos: ReviewPhoto[];
  [metric: string]: unknown;
}

export interface ShopMetricSummary {
  shopId: number;
  shopName: string;
  shopSlug: string;
  shopNeighborhood: string | null;
  cityName: string | null;
  reviewersCount: number;
  metrics: Record<string, number | null>;
  metricCounts: Record<string, number>;
}

export type CompareScope = "city" | "all";

export interface DrinkPageData {
  shop: Shop;
  drink: Drink;
  builds: DrinkBuildSummary[];
  activeBuild: DrinkBuildSummary | null;
  snapshot: Snapshot | null;
  reviews: Review[];
  totalReviewsForBuild: number;
  priceHistory: PriceObservation[];
  latestPrice: PriceObservation | null;
  shopComparisons: ShopMetricSummary[];
  compareScope: CompareScope;
  hasOtherCities: boolean;
  viewerHasPriorReview: boolean;
}

const METRIC_COLUMNS = METRICS.map((m) => `r.${m.key}`).join(", ");
const AVG_LATEST_METRIC_COLUMNS = METRICS.map((m) => `AVG(latest.${m.key}) AS ${m.key}`).join(", ");
const COUNT_LATEST_METRIC_COLUMNS = METRICS.map((m) => `COUNT(latest.${m.key}) AS ${m.key}Count`)
  .join(", ");

const SHOP_PRICES_JOIN = `
  LEFT JOIN (
    SELECT d.shopId,
           MIN(lp.priceCents) AS minPriceCents,
           MAX(lp.priceCents) AS maxPriceCents
    FROM Drinks d
    JOIN (
      SELECT drinkId, priceCents FROM (
        SELECT p.drinkId, p.priceCents,
               ROW_NUMBER() OVER (
                 PARTITION BY p.drinkId
                 ORDER BY p.observedAt DESC, p.createdAt DESC, p.id DESC
               ) AS rn
        FROM DrinkPriceHistory p
      ) ranked
      WHERE rn = 1
    ) lp ON lp.drinkId = d.id
    GROUP BY d.shopId
  ) prices ON prices.shopId = s.id
`;

function mapShop(row: Record<string, unknown>): Shop {
  return {
    id: Number(row.id),
    name: String(row.name),
    slug: String(row.slug),
    cityId: Number(row.cityId),
    cityName: String(row.cityName ?? "San Francisco"),
    citySlug: String(row.citySlug ?? "san-francisco"),
    cityRegion: row.cityRegion == null ? null : String(row.cityRegion),
    address: row.address == null ? null : String(row.address),
    neighborhood: row.neighborhood == null ? null : String(row.neighborhood),
    latitude: row.latitude == null ? null : Number(row.latitude),
    longitude: row.longitude == null ? null : Number(row.longitude),
  };
}

function mapDrink(row: Record<string, unknown>): Drink {
  const name = String(row.name);
  const description = row.description == null ? null : String(row.description);
  const rawType = row.drinkType == null ? null : String(row.drinkType);
  const drinkType: DrinkTypeKey = isValidDrinkType(rawType)
    ? rawType
    : inferDrinkType(name, description);
  return {
    id: Number(row.id),
    name,
    slug: String(row.slug),
    description,
    drinkType,
    milkApplicable: Number(row.milkApplicable ?? 1) === 1,
    shopId: Number(row.shopId),
  };
}

function mapReview(row: Record<string, unknown>, photos: ReviewPhoto[] = []): Review {
  const rawMilk = String(row.milkType ?? "none");
  const rawIce = row.iceLevel == null ? null : String(row.iceLevel);
  const rawSize = row.drinkSize == null ? null : String(row.drinkSize);
  const toppingsJson = String(row.toppingsJson ?? "[]");

  const review: Review = {
    id: Number(row.id),
    drinkId: Number(row.drinkId),
    shopId: Number(row.shopId),
    userId: String(row.userId),
    visitedAt: String(row.visitedAt),
    configKey: String(row.configKey),
    sweetnessPct: Number(row.sweetnessPct),
    milkType: isValidMilkType(rawMilk) ? rawMilk : "none",
    toppings: parseToppingsJson(toppingsJson),
    toppingsJson,
    iceLevel: isValidIceLevel(rawIce) ? rawIce : null,
    drinkSize: isValidDrinkSize(rawSize) ? rawSize : null,
    review: row.review == null ? null : String(row.review),
    priceCents: row.priceCents == null ? null : Number(row.priceCents),
    createdAt: String(row.createdAt),
    updatedAt: String(row.updatedAt),
    authorName: row.authorName == null ? null : String(row.authorName),
    photos,
  };

  for (const metric of METRICS) {
    const val = row[metric.key];
    review[metric.key] = val == null ? null : Number(val);
  }
  return review;
}

export async function listShops(
  db: D1Database,
  options: { cityId?: number; sort?: "name" | "rating" } = {},
): Promise<ShopWithStats[]> {
  const where = options.cityId != null ? "WHERE s.cityId = ?" : "";
  const orderBy = options.sort === "rating"
    ? "ORDER BY (averageOverall IS NULL) ASC, averageOverall DESC, reviewCount DESC, s.name COLLATE NOCASE ASC"
    : "ORDER BY reviewCount DESC, s.name COLLATE NOCASE ASC";

  const sql = `
    SELECT
      s.id, s.name, s.slug, s.cityId, s.address, s.neighborhood, s.latitude, s.longitude,
      c.name AS cityName, c.slug AS citySlug, c.region AS cityRegion,
      COUNT(DISTINCT d.id) AS drinkCount,
      COUNT(DISTINCT r.id) AS reviewCount,
      AVG(latest.overall) AS averageOverall,
      prices.minPriceCents,
      prices.maxPriceCents
    FROM Shops s
    JOIN Cities c ON c.id = s.cityId
    LEFT JOIN Drinks d ON d.shopId = s.id
    LEFT JOIN DrinkReviews r ON r.drinkId = d.id
    LEFT JOIN (
      SELECT shopId, overall FROM (
        SELECT dr.shopId, dr.overall,
               ROW_NUMBER() OVER (
                 PARTITION BY dr.drinkId, dr.configKey, dr.userId
                 ORDER BY dr.visitedAt DESC, dr.createdAt DESC, dr.id DESC
               ) AS rn
        FROM DrinkReviews dr
      ) ranked
      WHERE rn = 1
    ) latest ON latest.shopId = s.id
    ${SHOP_PRICES_JOIN}
    ${where}
    GROUP BY s.id
    ${orderBy}
  `;

  const stmt = options.cityId != null ? db.prepare(sql).bind(options.cityId) : db.prepare(sql);
  const { results } = await stmt.all<Record<string, unknown>>();

  return results.map((row) => ({
    ...mapShop(row),
    drinkCount: Number(row.drinkCount ?? 0),
    reviewCount: Number(row.reviewCount ?? 0),
    averageOverall: row.averageOverall == null ? null : Number(row.averageOverall),
    minPriceCents: row.minPriceCents == null ? null : Number(row.minPriceCents),
    maxPriceCents: row.maxPriceCents == null ? null : Number(row.maxPriceCents),
  }));
}

export async function getShopBySlug(db: D1Database, slug: string): Promise<Shop | null> {
  const row = await db
    .prepare(`
      SELECT
        s.id, s.name, s.slug, s.cityId, s.address, s.neighborhood, s.latitude, s.longitude,
        c.name AS cityName, c.slug AS citySlug, c.region AS cityRegion
      FROM Shops s
      JOIN Cities c ON c.id = s.cityId
      WHERE s.slug = ?
      LIMIT 1
    `)
    .bind(slug)
    .first<Record<string, unknown>>();
  return row ? mapShop(row) : null;
}

export async function listDrinksForShop(db: D1Database, shopId: number): Promise<DrinkListItem[]> {
  const { results } = await db
    .prepare(`
      SELECT
        d.id, d.name, d.slug, d.description, d.drinkType, d.milkApplicable, d.shopId,
        COUNT(DISTINCT r.configKey) AS buildCount,
        COUNT(DISTINCT r.id) AS reviewCount,
        (
          SELECT AVG(latest.overall)
          FROM (
            SELECT overall FROM (
              SELECT dr.overall,
                     ROW_NUMBER() OVER (
                       PARTITION BY dr.configKey, dr.userId
                       ORDER BY dr.visitedAt DESC, dr.createdAt DESC, dr.id DESC
                     ) AS rn
              FROM DrinkReviews dr
              WHERE dr.drinkId = d.id
            ) x
            WHERE rn = 1
          ) latest
        ) AS averageOverall,
        lp.priceCents AS latestPriceCents,
        lp.drinkSize AS latestDrinkSize,
        lp.observedAt AS latestPriceObservedAt
      FROM Drinks d
      LEFT JOIN DrinkReviews r ON r.drinkId = d.id
      LEFT JOIN (
        SELECT drinkId, priceCents, drinkSize, observedAt FROM (
          SELECT p.drinkId, p.priceCents, p.drinkSize, p.observedAt,
                 ROW_NUMBER() OVER (
                   PARTITION BY p.drinkId
                   ORDER BY p.observedAt DESC, p.createdAt DESC, p.id DESC
                 ) AS rn
          FROM DrinkPriceHistory p
        ) ranked
        WHERE rn = 1
      ) lp ON lp.drinkId = d.id
      WHERE d.shopId = ?
      GROUP BY d.id
      ORDER BY reviewCount DESC, d.name COLLATE NOCASE ASC
    `)
    .bind(shopId)
    .all<Record<string, unknown>>();

  return results.map((row) => {
    const rawSize = row.latestDrinkSize == null ? null : String(row.latestDrinkSize);
    return {
      ...mapDrink(row),
      buildCount: Number(row.buildCount ?? 0),
      reviewCount: Number(row.reviewCount ?? 0),
      averageOverall: row.averageOverall == null ? null : Number(row.averageOverall),
      latestPriceCents: row.latestPriceCents == null ? null : Number(row.latestPriceCents),
      latestDrinkSize: isValidDrinkSize(rawSize) ? rawSize : null,
      latestPriceObservedAt: row.latestPriceObservedAt == null
        ? null
        : String(row.latestPriceObservedAt),
    };
  });
}

export async function listBuildsForDrink(
  db: D1Database,
  drinkId: number,
): Promise<DrinkBuildSummary[]> {
  const { results } = await db
    .prepare(`
      SELECT
        r.configKey,
        r.sweetnessPct,
        r.milkType,
        r.toppingsJson,
        COUNT(*) AS reviewsCount,
        COUNT(DISTINCT r.userId) AS reviewersCount,
        MAX(r.visitedAt) AS latestVisitedAt,
        (
          SELECT AVG(latest.overall)
          FROM (
            SELECT overall FROM (
              SELECT dr.overall,
                     ROW_NUMBER() OVER (
                       PARTITION BY dr.userId
                       ORDER BY dr.visitedAt DESC, dr.createdAt DESC, dr.id DESC
                     ) AS rn
              FROM DrinkReviews dr
              WHERE dr.drinkId = r.drinkId AND dr.configKey = r.configKey
            ) x
            WHERE rn = 1
          ) latest
        ) AS averageOverall
      FROM DrinkReviews r
      WHERE r.drinkId = ?
      GROUP BY r.configKey
      ORDER BY reviewsCount DESC, latestVisitedAt DESC, r.configKey ASC
    `)
    .bind(drinkId)
    .all<Record<string, unknown>>();

  return results.map((row) => {
    const rawMilk = String(row.milkType ?? "none");
    return {
      configKey: String(row.configKey),
      sweetnessPct: Number(row.sweetnessPct),
      milkType: isValidMilkType(rawMilk) ? rawMilk : "none",
      toppings: parseToppingsJson(String(row.toppingsJson ?? "[]")),
      reviewsCount: Number(row.reviewsCount ?? 0),
      reviewersCount: Number(row.reviewersCount ?? 0),
      averageOverall: row.averageOverall == null ? null : Number(row.averageOverall),
      latestVisitedAt: String(row.latestVisitedAt ?? ""),
    };
  });
}

export async function listPhotosByReviewIds(
  db: D1Database,
  reviewIds: number[],
): Promise<Map<number, ReviewPhoto[]>> {
  const byReview = new Map<number, ReviewPhoto[]>();
  if (reviewIds.length === 0) return byReview;

  const placeholders = reviewIds.map(() => "?").join(", ");
  const { results } = await db
    .prepare(`
      SELECT id, reviewId, r2Key, contentType, byteSize, position
      FROM ReviewPhotos
      WHERE reviewId IN (${placeholders})
      ORDER BY position ASC, id ASC
    `)
    .bind(...reviewIds)
    .all<Record<string, unknown>>();

  for (const row of results) {
    const reviewId = Number(row.reviewId);
    const r2Key = String(row.r2Key);
    const photo: ReviewPhoto = {
      id: Number(row.id),
      reviewId,
      r2Key,
      url: photoUrlFromKey(r2Key),
      contentType: String(row.contentType),
      byteSize: Number(row.byteSize),
      position: Number(row.position ?? 0),
    };
    const list = byReview.get(reviewId) ?? [];
    list.push(photo);
    byReview.set(reviewId, list);
  }
  return byReview;
}

export async function listPhotosForReview(
  db: D1Database,
  reviewId: number,
): Promise<ReviewPhoto[]> {
  const map = await listPhotosByReviewIds(db, [reviewId]);
  return map.get(reviewId) ?? [];
}

async function listShopMetricComparisons(
  db: D1Database,
  options: { cityId?: number },
): Promise<ShopMetricSummary[]> {
  const where = options.cityId != null ? "WHERE s.cityId = ?" : "";
  const sql = `
    SELECT
      s.id AS shopId,
      s.name AS shopName,
      s.slug AS shopSlug,
      s.neighborhood AS shopNeighborhood,
      c.name AS cityName,
      COUNT(DISTINCT latest.userId) AS reviewersCount,
      ${AVG_LATEST_METRIC_COLUMNS},
      ${COUNT_LATEST_METRIC_COLUMNS}
    FROM Shops s
    JOIN Cities c ON c.id = s.cityId
    JOIN (
      SELECT * FROM (
        SELECT r.*,
               ROW_NUMBER() OVER (
                 PARTITION BY r.drinkId, r.configKey, r.userId
                 ORDER BY r.visitedAt DESC, r.createdAt DESC, r.id DESC
               ) AS rn
        FROM DrinkReviews r
      ) ranked
      WHERE rn = 1
    ) latest ON latest.shopId = s.id
    ${where}
    GROUP BY s.id
    ORDER BY s.name COLLATE NOCASE ASC
  `;

  const stmt = options.cityId != null ? db.prepare(sql).bind(options.cityId) : db.prepare(sql);
  const { results } = await stmt.all<Record<string, unknown>>();

  return results.map((row) => {
    const metrics: Record<string, number | null> = {};
    const metricCounts: Record<string, number> = {};
    for (const metric of METRICS) {
      metrics[metric.key] = row[metric.key] == null ? null : Number(row[metric.key]);
      metricCounts[metric.key] = Number(row[`${metric.key}Count`] ?? 0);
    }
    return {
      shopId: Number(row.shopId),
      shopName: String(row.shopName),
      shopSlug: String(row.shopSlug),
      shopNeighborhood: row.shopNeighborhood == null ? null : String(row.shopNeighborhood),
      cityName: row.cityName == null ? null : String(row.cityName),
      reviewersCount: Number(row.reviewersCount ?? 0),
      metrics,
      metricCounts,
    };
  });
}

export async function getDrinkPage(
  db: D1Database,
  shopSlug: string,
  drinkSlug: string,
  options: {
    configKey?: string | null;
    viewerId?: string | null;
    limit?: number;
    compareScope?: CompareScope;
  } = {},
): Promise<DrinkPageData | null> {
  const shop = await getShopBySlug(db, shopSlug);
  if (!shop) return null;

  const drinkRow = await db
    .prepare(`SELECT * FROM Drinks WHERE shopId = ? AND slug = ? LIMIT 1`)
    .bind(shop.id, drinkSlug)
    .first<Record<string, unknown>>();
  if (!drinkRow) return null;
  const drink = mapDrink(drinkRow);

  const limit = Math.max(0, Math.min(options.limit ?? 25, 100));
  const compareScope: CompareScope = options.compareScope === "all" ? "all" : "city";

  const builds = await listBuildsForDrink(db, drink.id);
  const requestedConfig = options.configKey?.trim() || null;
  const activeBuild = requestedConfig
    ? builds.find((b) => b.configKey === requestedConfig) ?? builds[0] ?? null
    : builds[0] ?? null;

  const [snapshot, reviewsRes, priceRes, shopComparisons, otherCityRow, viewerPriorRow] =
    await Promise.all([
      activeBuild ? latestSnapshot(db, drink.id, activeBuild.configKey) : Promise.resolve(null),
      activeBuild && limit > 0
        ? db
          .prepare(`
            SELECT
              r.id, r.drinkId, r.shopId, r.userId, r.visitedAt,
              r.configKey, r.sweetnessPct, r.milkType, r.toppingsJson,
              r.iceLevel, r.drinkSize, r.review,
              ${METRIC_COLUMNS},
              r.createdAt, r.updatedAt,
              u.name AS authorName,
              p.priceCents
            FROM DrinkReviews r
            LEFT JOIN user u ON u.id = r.userId
            LEFT JOIN DrinkPriceHistory p ON p.reviewId = r.id
            WHERE r.drinkId = ? AND r.configKey = ?
            ORDER BY r.visitedAt DESC, r.createdAt DESC, r.id DESC
            LIMIT ?
          `)
          .bind(drink.id, activeBuild.configKey, limit)
          .all<Record<string, unknown>>()
        : Promise.resolve({ results: [] as Record<string, unknown>[] }),
      db
        .prepare(`
          SELECT
            p.id, p.drinkId, p.reviewId, p.userId, p.observedAt, p.priceCents, p.drinkSize,
            p.createdAt, u.name AS authorName
          FROM DrinkPriceHistory p
          LEFT JOIN user u ON u.id = p.userId
          WHERE p.drinkId = ?
          ORDER BY p.observedAt ASC, p.createdAt ASC, p.id ASC
        `)
        .bind(drink.id)
        .all<Record<string, unknown>>(),
      listShopMetricComparisons(
        db,
        compareScope === "city" ? { cityId: shop.cityId } : {},
      ),
      db
        .prepare(`SELECT 1 AS ok FROM Shops WHERE cityId != ? LIMIT 1`)
        .bind(shop.cityId)
        .first<{ ok: number }>(),
      options.viewerId
        ? db
          .prepare(`SELECT id FROM DrinkReviews WHERE drinkId = ? AND userId = ? LIMIT 1`)
          .bind(drink.id, options.viewerId)
          .first<{ id: number }>()
        : Promise.resolve(null),
    ]);

  const reviewIds = reviewsRes.results.map((r) => Number(r.id));
  const photosMap = await listPhotosByReviewIds(db, reviewIds);
  const reviews = reviewsRes.results.map((row) =>
    mapReview(row, photosMap.get(Number(row.id)) ?? [])
  );

  const priceHistory: PriceObservation[] = priceRes.results.map((row) => {
    const rawSize = row.drinkSize == null ? null : String(row.drinkSize);
    return {
      id: Number(row.id),
      drinkId: Number(row.drinkId),
      reviewId: row.reviewId == null ? null : Number(row.reviewId),
      userId: row.userId == null ? null : String(row.userId),
      observedAt: String(row.observedAt),
      priceCents: Number(row.priceCents),
      drinkSize: isValidDrinkSize(rawSize) ? rawSize : null,
      createdAt: String(row.createdAt),
      authorName: row.authorName == null ? null : String(row.authorName),
    };
  });

  return {
    shop,
    drink,
    builds,
    activeBuild,
    snapshot,
    reviews,
    totalReviewsForBuild: activeBuild?.reviewsCount ?? 0,
    priceHistory,
    latestPrice: priceHistory.length > 0 ? priceHistory[priceHistory.length - 1] : null,
    shopComparisons,
    compareScope,
    hasOtherCities: Boolean(otherCityRow),
    viewerHasPriorReview: Boolean(viewerPriorRow),
  };
}

export async function findReviewByVisit(
  db: D1Database,
  drinkId: number,
  configKey: string,
  userId: string,
  visitedAt: string,
  excludeReviewId?: number,
): Promise<{ id: number; configKey: string } | null> {
  const sql = excludeReviewId != null
    ? `SELECT id, configKey FROM DrinkReviews
       WHERE drinkId = ? AND configKey = ? AND userId = ? AND visitedAt = ? AND id != ?
       LIMIT 1`
    : `SELECT id, configKey FROM DrinkReviews
       WHERE drinkId = ? AND configKey = ? AND userId = ? AND visitedAt = ?
       LIMIT 1`;
  const stmt = excludeReviewId != null
    ? db.prepare(sql).bind(drinkId, configKey, userId, visitedAt, excludeReviewId)
    : db.prepare(sql).bind(drinkId, configKey, userId, visitedAt);

  const row = await stmt.first<{ id: number; configKey: string }>();
  return row ? { id: Number(row.id), configKey: String(row.configKey) } : null;
}

export async function getReviewForEdit(
  db: D1Database,
  reviewId: number,
  drinkId: number,
  userId: string,
): Promise<Review | null> {
  const row = await db
    .prepare(`
      SELECT
        r.id, r.drinkId, r.shopId, r.userId, r.visitedAt,
        r.configKey, r.sweetnessPct, r.milkType, r.toppingsJson,
        r.iceLevel, r.drinkSize, r.review,
        ${METRIC_COLUMNS},
        r.createdAt, r.updatedAt,
        u.name AS authorName,
        p.priceCents
      FROM DrinkReviews r
      LEFT JOIN user u ON u.id = r.userId
      LEFT JOIN DrinkPriceHistory p ON p.reviewId = r.id
      WHERE r.id = ? AND r.drinkId = ? AND r.userId = ?
      LIMIT 1
    `)
    .bind(reviewId, drinkId, userId)
    .first<Record<string, unknown>>();

  if (!row) return null;
  const photos = await listPhotosForReview(db, reviewId);
  return mapReview(row, photos);
}

export async function getLatestReviewByUser(
  db: D1Database,
  drinkId: number,
  userId: string,
  configKey?: string | null,
): Promise<Review | null> {
  const sql = configKey
    ? `SELECT r.*, u.name AS authorName, p.priceCents
       FROM DrinkReviews r
       LEFT JOIN user u ON u.id = r.userId
       LEFT JOIN DrinkPriceHistory p ON p.reviewId = r.id
       WHERE r.drinkId = ? AND r.userId = ? AND r.configKey = ?
       ORDER BY r.visitedAt DESC, r.createdAt DESC, r.id DESC
       LIMIT 1`
    : `SELECT r.*, u.name AS authorName, p.priceCents
       FROM DrinkReviews r
       LEFT JOIN user u ON u.id = r.userId
       LEFT JOIN DrinkPriceHistory p ON p.reviewId = r.id
       WHERE r.drinkId = ? AND r.userId = ?
       ORDER BY r.visitedAt DESC, r.createdAt DESC, r.id DESC
       LIMIT 1`;
  const stmt = configKey
    ? db.prepare(sql).bind(drinkId, userId, configKey)
    : db.prepare(sql).bind(drinkId, userId);

  const row = await stmt.first<Record<string, unknown>>();
  return row ? mapReview(row) : null;
}

export { hydrateSnapshot };
