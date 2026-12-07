import { type Metric, METRICS, SCORE_MAX, SCORE_MIN } from "../lib/metrics.ts";

/**
 * Rebuilds pre-computed histograms for one specific `(drinkId, configKey)` drink order.
 *
 * Each chart counts every drinker's **latest visit for that exact order only**
 * (`PARTITION BY r.userId ORDER BY r.visitedAt DESC, r.createdAt DESC, r.id DESC`),
 * so visiting twenty times never grants twenty votes.
 *
 * Cloudflare D1 caps aggregate terms per SELECT at 100, so 9 metrics × 10
 * buckets are split into chunks of at most 7 metrics (<= 71 aggregate terms)
 * executed together inside the same atomic batch.
 */

const SNAPSHOT_METRIC_CHUNK_SIZE = 7;

function chunkMetrics(metrics: Metric[], size: number): Metric[][] {
  const chunks: Metric[][] = [];
  for (let i = 0; i < metrics.length; i += size) {
    chunks.push(metrics.slice(i, i + size));
  }
  return chunks;
}

const METRIC_CHUNKS = chunkMetrics(METRICS, SNAPSHOT_METRIC_CHUNK_SIZE);
const FIRST_CHUNK_METRICS = METRIC_CHUNKS[0] ?? [];
const REMAINING_METRIC_CHUNKS = METRIC_CHUNKS.slice(1);

function jsonArraySelectFor(metricKey: string): string {
  const buckets: string[] = [];
  for (let n = SCORE_MIN; n <= SCORE_MAX; n++) {
    buckets.push(`COALESCE(SUM(latest.${metricKey} = ${n}), 0)`);
  }
  return `json_array(${buckets.join(", ")})`;
}

const FIRST_CHUNK_COLUMNS = FIRST_CHUNK_METRICS.map((m) => `${m.key}Counts`).join(", ");
const FIRST_CHUNK_SELECTS = FIRST_CHUNK_METRICS.map((m) => jsonArraySelectFor(m.key)).join(",\n  ");

function buildSingleUpdateSql(chunk: Metric[]): string {
  const selectsAliased = chunk
    .map((m) => `${jsonArraySelectFor(m.key)} AS ${m.key}Counts`)
    .join(",\n    ");
  const setClauses = chunk
    .map((m) => `${m.key}Counts = agg.${m.key}Counts`)
    .join(",\n  ");
  return `
UPDATE DrinkReviewsAggregateSnapshots
SET
  ${setClauses}
FROM (
  SELECT
    ${selectsAliased}
  FROM (
    SELECT * FROM (
      SELECT r.*,
             ROW_NUMBER() OVER (
               PARTITION BY r.userId ORDER BY r.visitedAt DESC, r.createdAt DESC, r.id DESC
             ) AS visit_rank
      FROM DrinkReviews r
      WHERE r.drinkId = ? AND r.configKey = ?
    ) ranked
    WHERE visit_rank = 1
  ) latest
) agg
WHERE DrinkReviewsAggregateSnapshots.drinkId = ?
  AND DrinkReviewsAggregateSnapshots.configKey = ?
  AND DrinkReviewsAggregateSnapshots.snapshot_date = date('now')`;
}

function buildAllUpdateSql(chunk: Metric[]): string {
  const selectsAliased = chunk
    .map((m) => `${jsonArraySelectFor(m.key)} AS ${m.key}Counts`)
    .join(",\n    ");
  const setClauses = chunk
    .map((m) => `${m.key}Counts = agg.${m.key}Counts`)
    .join(",\n  ");
  return `UPDATE DrinkReviewsAggregateSnapshots
SET
  ${setClauses}
FROM (
  SELECT latest.drinkId AS targetDrinkId,
         latest.configKey AS targetConfigKey,
         ${selectsAliased}
  FROM (
    SELECT * FROM (
      SELECT r.*,
             ROW_NUMBER() OVER (
               PARTITION BY r.drinkId, r.configKey, r.userId
               ORDER BY r.visitedAt DESC, r.createdAt DESC, r.id DESC
             ) AS visit_rank
      FROM DrinkReviews r
    ) ranked
    WHERE visit_rank = 1
  ) latest
  GROUP BY latest.drinkId, latest.configKey
) agg
WHERE DrinkReviewsAggregateSnapshots.drinkId = agg.targetDrinkId
  AND DrinkReviewsAggregateSnapshots.configKey = agg.targetConfigKey
  AND DrinkReviewsAggregateSnapshots.snapshot_date = date('now')`;
}

export const RECOMPUTE_SNAPSHOT_PART1_SQL = `
INSERT OR REPLACE INTO DrinkReviewsAggregateSnapshots (
  drinkId, configKey, snapshot_date, reviewsCount, reviewersCount, ${FIRST_CHUNK_COLUMNS}
)
SELECT ?, ?, date('now'),
  (SELECT COUNT(*) FROM DrinkReviews WHERE drinkId = ? AND configKey = ?),
  COUNT(DISTINCT latest.userId),
  ${FIRST_CHUNK_SELECTS}
FROM (
  SELECT * FROM (
    SELECT r.*,
           ROW_NUMBER() OVER (
             PARTITION BY r.userId ORDER BY r.visitedAt DESC, r.createdAt DESC, r.id DESC
           ) AS visit_rank
    FROM DrinkReviews r
    WHERE r.drinkId = ? AND r.configKey = ?
  ) ranked
  WHERE visit_rank = 1
) latest`;

const RECOMPUTE_SNAPSHOT_UPDATE_SQLS = REMAINING_METRIC_CHUNKS.map(buildSingleUpdateSql);

const PRUNE_EMPTY_ORDER_SNAPSHOT_SQL = `
DELETE FROM DrinkReviewsAggregateSnapshots
WHERE drinkId = ? AND configKey = ?
  AND NOT EXISTS (
    SELECT 1 FROM DrinkReviews WHERE drinkId = ? AND configKey = ?
  )`;

/** Multi-part recompute SQL for every reviewed `(drinkId, configKey)` drink order. */
export const RECOMPUTE_ALL_SNAPSHOTS_SQL: string[] = [
  `DELETE FROM DrinkReviewsAggregateSnapshots
   WHERE NOT EXISTS (
     SELECT 1 FROM DrinkReviews r
     WHERE r.drinkId = DrinkReviewsAggregateSnapshots.drinkId
       AND r.configKey = DrinkReviewsAggregateSnapshots.configKey
   )`,
  `INSERT OR REPLACE INTO DrinkReviewsAggregateSnapshots (
  drinkId, configKey, snapshot_date, reviewsCount, reviewersCount, ${FIRST_CHUNK_COLUMNS}
)
SELECT latest.drinkId, latest.configKey, date('now'),
  (SELECT COUNT(*) FROM DrinkReviews r_all
   WHERE r_all.drinkId = latest.drinkId AND r_all.configKey = latest.configKey),
  COUNT(DISTINCT latest.userId),
  ${FIRST_CHUNK_SELECTS}
FROM (
  SELECT * FROM (
    SELECT r.*,
           ROW_NUMBER() OVER (
             PARTITION BY r.drinkId, r.configKey, r.userId
             ORDER BY r.visitedAt DESC, r.createdAt DESC, r.id DESC
           ) AS visit_rank
    FROM DrinkReviews r
  ) ranked
  WHERE visit_rank = 1
) latest
GROUP BY latest.drinkId, latest.configKey`,
  ...REMAINING_METRIC_CHUNKS.map(buildAllUpdateSql),
];

/** Prepared statements that refresh one `(drinkId, configKey)` snapshot atomically. */
export function snapshotStatements(
  db: D1Database,
  drinkId: number,
  configKey: string,
): D1PreparedStatement[] {
  return [
    db
      .prepare(RECOMPUTE_SNAPSHOT_PART1_SQL)
      .bind(drinkId, configKey, drinkId, configKey, drinkId, configKey),
    ...RECOMPUTE_SNAPSHOT_UPDATE_SQLS.map((sql) =>
      db.prepare(sql).bind(drinkId, configKey, drinkId, configKey)
    ),
    db
      .prepare(PRUNE_EMPTY_ORDER_SNAPSHOT_SQL)
      .bind(drinkId, configKey, drinkId, configKey),
  ];
}

export interface Snapshot {
  id: number;
  drinkId: number;
  configKey: string;
  snapshot_date: string;
  reviewsCount: number;
  reviewersCount: number;
  [column: string]: unknown;
}

/**
 * Expands JSON array columns (`baseFlavorCounts`, …) into flat
 * `${metric}${1..10}Count` fields expected by the chart renderers.
 */
export function hydrateSnapshot(row: Record<string, unknown> | null | undefined): Snapshot | null {
  if (!row) return null;
  const hydrated: Snapshot = {
    id: Number(row.id),
    drinkId: Number(row.drinkId),
    configKey: String(row.configKey ?? ""),
    snapshot_date: String(row.snapshot_date),
    reviewsCount: Number(row.reviewsCount ?? 0),
    reviewersCount: Number(row.reviewersCount ?? 0),
  };

  for (const metric of METRICS) {
    const raw = row[`${metric.key}Counts`];
    let parsed: unknown[] = [];
    if (typeof raw === "string") {
      try {
        const value = JSON.parse(raw);
        if (Array.isArray(value)) parsed = value;
      } catch {
        parsed = [];
      }
    } else if (Array.isArray(raw)) {
      parsed = raw;
    }

    for (let score = SCORE_MIN; score <= SCORE_MAX; score++) {
      const fromArray = parsed[score - SCORE_MIN];
      const fallback = row[`${metric.key}${score}Count`];
      hydrated[`${metric.key}${score}Count`] = Number(fromArray ?? fallback ?? 0);
    }
  }

  return hydrated;
}

/** Most recent snapshot for one `(drinkId, configKey)` drink order. */
export async function latestSnapshot(
  db: D1Database,
  drinkId: number,
  configKey: string,
): Promise<Snapshot | null> {
  const row = await db
    .prepare(
      `SELECT * FROM DrinkReviewsAggregateSnapshots
       WHERE drinkId = ? AND configKey = ?
       ORDER BY snapshot_date DESC, id DESC
       LIMIT 1`,
    )
    .bind(drinkId, configKey)
    .first<Record<string, unknown>>();
  return hydrateSnapshot(row);
}
