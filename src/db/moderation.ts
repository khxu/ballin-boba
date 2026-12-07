import {
  type ContentToneLabel,
  type HumanReviewStatus,
  MAX_MODERATION_REVIEW_NOTES_LENGTH,
  type ModerationAction,
  type ModerationContentType,
  type ModerationDecision,
  type ModerationEvaluation,
  type ModerationMode,
  type ModerationStatus,
  type SentimentLabel,
} from "../lib/moderation.ts";
import { deleteR2Objects } from "../lib/photos.ts";
import { deleteReviewAsAdmin } from "./reviews.ts";

/**
 * D1 persistence and admin analytics queries for `ContentModerationLogs`.
 */

export interface ModerationLogRow {
  id: number;
  contentType: ModerationContentType;
  action: ModerationAction;
  contentId: number | null;
  parentId: number | null;
  userId: string | null;
  authorName: string | null;
  authorEmail: string | null;
  contentSnapshot: string;
  contentHash: string;
  photoCount: number;
  photosEvaluated: number;
  model: string;
  schemaVersion: string;
  mode: ModerationMode;
  status: ModerationStatus;
  errorMessage: string | null;
  latencyMs: number | null;
  decision: ModerationDecision;
  decisionReasons: string[];
  maxRiskScore: number | null;
  isSpam: number | null;
  isHarassment: number | null;
  isHateSpeech: number | null;
  isSexualOrNsfw: number | null;
  isViolenceOrThreats: number | null;
  isOffTopic: number | null;
  isPromptInjection: number | null;
  hasPiiOrDoxxing: number | null;
  isConstructive: number | null;
  hasFoodSafetyConcern: number | null;
  isSuspectedShill: number | null;
  sentiment: SentimentLabel | null;
  sentimentConfidence: number | null;
  contentTone: ContentToneLabel | null;
  contentToneConfidence: number | null;
  answersJson: string | null;
  humanReviewStatus: HumanReviewStatus;
  reviewedByUserId: string | null;
  reviewedByEmail: string | null;
  reviewedAt: string | null;
  reviewNotes: string | null;
  createdAt: string;
  /** Resolved public URL when the content still exists live in D1. */
  liveHref: string | null;
  /** True when the referenced entity still exists and can be deleted by an admin. */
  canDeleteLiveContent: boolean;
}

export interface ModerationSummaryStats {
  totalCount: number;
  last7DaysCount: number;
  allowCount: number;
  flagCount: number;
  blockCount: number;
  errorCount: number;
  unreviewedQueueCount: number;
  avgLatencyMs: number | null;
  sentimentCounts: Record<SentimentLabel, number>;
}

export type ModerationLogFilter = "queue" | "blocked" | "flagged" | "errors" | "all";

/**
 * Best-effort write of a moderation evaluation to `ContentModerationLogs`.
 * Never throws so a logging failure cannot break a user's saved submission.
 */
export async function recordModerationLog(
  db: D1Database,
  evaluation: ModerationEvaluation,
  links: { contentId?: number | null; parentId?: number | null } = {},
): Promise<number | null> {
  if (!evaluation.shouldLog) return null;

  const s = evaluation.scores;
  const reasonsJson = evaluation.decisionReasons.length > 0
    ? JSON.stringify(evaluation.decisionReasons)
    : null;

  try {
    const res = await db
      .prepare(`
        INSERT INTO ContentModerationLogs (
          contentType, action, contentId, parentId, userId,
          contentSnapshot, contentHash, photoCount, photosEvaluated,
          model, schemaVersion, mode, status, errorMessage, latencyMs,
          decision, decisionReasons, maxRiskScore,
          isSpam, isHarassment, isHateSpeech, isSexualOrNsfw,
          isViolenceOrThreats, isOffTopic, isPromptInjection, hasPiiOrDoxxing,
          isConstructive, hasFoodSafetyConcern, isSuspectedShill,
          sentiment, sentimentConfidence, contentTone, contentToneConfidence,
          answersJson
        ) VALUES (
          ?, ?, ?, ?, ?,
          ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?,
          ?, ?, ?,
          ?, ?, ?, ?,
          ?, ?, ?, ?,
          ?, ?, ?,
          ?, ?, ?, ?,
          ?
        )
      `)
      .bind(
        evaluation.contentType,
        evaluation.action,
        links.contentId ?? null,
        links.parentId ?? null,
        evaluation.userId,
        evaluation.contentSnapshot,
        evaluation.contentHash,
        evaluation.photoCount,
        evaluation.photosEvaluated,
        evaluation.model,
        evaluation.schemaVersion,
        evaluation.mode,
        evaluation.status,
        evaluation.errorMessage,
        evaluation.latencyMs,
        evaluation.decision,
        reasonsJson,
        s.maxRiskScore,
        s.isSpam,
        s.isHarassment,
        s.isHateSpeech,
        s.isSexualOrNsfw,
        s.isViolenceOrThreats,
        s.isOffTopic,
        s.isPromptInjection,
        s.hasPiiOrDoxxing,
        s.isConstructive,
        s.hasFoodSafetyConcern,
        s.isSuspectedShill,
        s.sentiment,
        s.sentimentConfidence,
        s.contentTone,
        s.contentToneConfidence,
        evaluation.answersJson,
      )
      .run();

    const id = Number(res.meta?.last_row_id ?? 0);
    return id > 0 ? id : null;
  } catch (err) {
    console.error("Failed to persist ContentModerationLogs row", err);
    return null;
  }
}

export async function getModerationSummaryStats(db: D1Database): Promise<ModerationSummaryStats> {
  const [summaryRes, sentimentRes] = await db.batch([
    db.prepare(`
      SELECT
        COUNT(*) AS totalCount,
        SUM(CASE WHEN createdAt >= datetime('now', '-7 days') THEN 1 ELSE 0 END) AS last7DaysCount,
        SUM(CASE WHEN decision = 'allow' THEN 1 ELSE 0 END) AS allowCount,
        SUM(CASE WHEN decision = 'flag' THEN 1 ELSE 0 END) AS flagCount,
        SUM(CASE WHEN decision = 'block' THEN 1 ELSE 0 END) AS blockCount,
        SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END) AS errorCount,
        SUM(CASE WHEN humanReviewStatus = 'unreviewed' AND (decision IN ('flag', 'block') OR status = 'error') THEN 1 ELSE 0 END) AS unreviewedQueueCount,
        AVG(CASE WHEN status = 'ok' AND latencyMs IS NOT NULL THEN latencyMs END) AS avgLatencyMs
      FROM ContentModerationLogs
    `),
    db.prepare(`
      SELECT sentiment, COUNT(*) AS count
      FROM ContentModerationLogs
      WHERE sentiment IS NOT NULL
      GROUP BY sentiment
    `),
  ]);

  const row = (summaryRes.results[0] ?? {}) as Record<string, unknown>;
  const sentimentCounts: Record<SentimentLabel, number> = {
    positive: 0,
    mixed: 0,
    negative: 0,
    neutral: 0,
  };

  for (const sRow of sentimentRes.results as Array<{ sentiment: string; count: number }>) {
    if (sRow.sentiment in sentimentCounts) {
      sentimentCounts[sRow.sentiment as SentimentLabel] = Number(sRow.count ?? 0);
    }
  }

  return {
    totalCount: Number(row.totalCount ?? 0),
    last7DaysCount: Number(row.last7DaysCount ?? 0),
    allowCount: Number(row.allowCount ?? 0),
    flagCount: Number(row.flagCount ?? 0),
    blockCount: Number(row.blockCount ?? 0),
    errorCount: Number(row.errorCount ?? 0),
    unreviewedQueueCount: Number(row.unreviewedQueueCount ?? 0),
    avgLatencyMs: row.avgLatencyMs == null ? null : Math.round(Number(row.avgLatencyMs)),
    sentimentCounts,
  };
}

function parseReasonsJson(raw: unknown): string[] {
  if (typeof raw !== "string" || !raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

function toNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export async function listModerationLogs(
  db: D1Database,
  options: {
    filter?: ModerationLogFilter;
    contentType?: ModerationContentType | "all";
    limit?: number;
  } = {},
): Promise<ModerationLogRow[]> {
  const filter = options.filter ?? "queue";
  const contentType = options.contentType ?? "all";
  const limit = Math.min(Math.max(options.limit ?? 60, 1), 200);

  const conditions: string[] = [];
  const bindings: unknown[] = [];

  if (filter === "queue") {
    conditions.push(
      `m.humanReviewStatus = 'unreviewed' AND (m.decision IN ('flag', 'block') OR m.status = 'error')`,
    );
  } else if (filter === "blocked") {
    conditions.push(`m.decision = 'block'`);
  } else if (filter === "flagged") {
    conditions.push(`m.decision = 'flag'`);
  } else if (filter === "errors") {
    conditions.push(`m.status = 'error'`);
  }

  if (contentType !== "all") {
    conditions.push(`m.contentType = ?`);
    bindings.push(contentType);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

  const { results } = await db
    .prepare(`
      SELECT
        m.*,
        NULLIF(TRIM(COALESCE(u.name, '')), '') AS authorName,
        u.email AS authorEmail,
        rev.email AS reviewedByEmail,
        dr.id AS liveReviewId,
        dr.configKey AS reviewConfigKey,
        d.slug AS reviewDrinkSlug,
        s.slug AS reviewShopSlug
      FROM ContentModerationLogs m
      LEFT JOIN user u ON u.id = m.userId
      LEFT JOIN user rev ON rev.id = m.reviewedByUserId
      LEFT JOIN DrinkReviews dr
        ON m.contentType IN ('review', 'shop_submission')
       AND m.contentId = dr.id
      LEFT JOIN Drinks d ON d.id = dr.drinkId
      LEFT JOIN Shops s ON s.id = dr.shopId
      ${whereClause}
      ORDER BY m.createdAt DESC, m.id DESC
      LIMIT ?
    `)
    .bind(...bindings, limit)
    .all<Record<string, unknown>>();

  return results.map((row) => {
    const liveReviewId = toNullableNumber(row.liveReviewId);
    const shopSlug = row.reviewShopSlug ? String(row.reviewShopSlug) : null;
    const drinkSlug = row.reviewDrinkSlug ? String(row.reviewDrinkSlug) : null;
    const configKey = row.reviewConfigKey ? String(row.reviewConfigKey) : "";

    const liveHref = liveReviewId !== null && shopSlug && drinkSlug
      ? `/${shopSlug}/${drinkSlug}${configKey ? `?config=${encodeURIComponent(configKey)}` : ""}#review-${liveReviewId}`
      : null;

    return {
      id: Number(row.id),
      contentType: String(row.contentType) as ModerationContentType,
      action: String(row.action) as ModerationAction,
      contentId: toNullableNumber(row.contentId),
      parentId: toNullableNumber(row.parentId),
      userId: row.userId ? String(row.userId) : null,
      authorName: row.authorName ? String(row.authorName) : null,
      authorEmail: row.authorEmail ? String(row.authorEmail) : null,
      contentSnapshot: String(row.contentSnapshot ?? ""),
      contentHash: String(row.contentHash ?? ""),
      photoCount: Number(row.photoCount ?? 0),
      photosEvaluated: Number(row.photosEvaluated ?? 0),
      model: String(row.model),
      schemaVersion: String(row.schemaVersion),
      mode: String(row.mode ?? "enforce") as ModerationMode,
      status: String(row.status) as ModerationStatus,
      errorMessage: row.errorMessage ? String(row.errorMessage) : null,
      latencyMs: toNullableNumber(row.latencyMs),
      decision: String(row.decision) as ModerationDecision,
      decisionReasons: parseReasonsJson(row.decisionReasons),
      maxRiskScore: toNullableNumber(row.maxRiskScore),
      isSpam: toNullableNumber(row.isSpam),
      isHarassment: toNullableNumber(row.isHarassment),
      isHateSpeech: toNullableNumber(row.isHateSpeech),
      isSexualOrNsfw: toNullableNumber(row.isSexualOrNsfw),
      isViolenceOrThreats: toNullableNumber(row.isViolenceOrThreats),
      isOffTopic: toNullableNumber(row.isOffTopic),
      isPromptInjection: toNullableNumber(row.isPromptInjection),
      hasPiiOrDoxxing: toNullableNumber(row.hasPiiOrDoxxing),
      isConstructive: toNullableNumber(row.isConstructive),
      hasFoodSafetyConcern: toNullableNumber(row.hasFoodSafetyConcern),
      isSuspectedShill: toNullableNumber(row.isSuspectedShill),
      sentiment: row.sentiment ? (String(row.sentiment) as SentimentLabel) : null,
      sentimentConfidence: toNullableNumber(row.sentimentConfidence),
      contentTone: row.contentTone ? (String(row.contentTone) as ContentToneLabel) : null,
      contentToneConfidence: toNullableNumber(row.contentToneConfidence),
      answersJson: row.answersJson ? String(row.answersJson) : null,
      humanReviewStatus: String(row.humanReviewStatus ?? "unreviewed") as HumanReviewStatus,
      reviewedByUserId: row.reviewedByUserId ? String(row.reviewedByUserId) : null,
      reviewedByEmail: row.reviewedByEmail ? String(row.reviewedByEmail) : null,
      reviewedAt: row.reviewedAt ? String(row.reviewedAt) : null,
      reviewNotes: row.reviewNotes ? String(row.reviewNotes) : null,
      createdAt: String(row.createdAt),
      liveHref,
      canDeleteLiveContent: liveReviewId !== null,
    };
  });
}

export async function updateModerationHumanReview(
  db: D1Database,
  params: {
    id: number;
    status: HumanReviewStatus;
    adminUserId: string;
    reviewNotes: string | null;
  },
): Promise<boolean> {
  const cleanNotes = params.reviewNotes
    ? params.reviewNotes.trim().slice(0, MAX_MODERATION_REVIEW_NOTES_LENGTH) || null
    : null;

  const res = await db
    .prepare(`
      UPDATE ContentModerationLogs
      SET humanReviewStatus = ?,
          reviewedByUserId = ?,
          reviewedAt = datetime('now'),
          reviewNotes = COALESCE(?, reviewNotes)
      WHERE id = ?
    `)
    .bind(params.status, params.adminUserId, cleanNotes, params.id)
    .run();

  return Number(res.meta?.changes ?? 0) > 0;
}

export async function deleteModeratedContentByLogId(
  db: D1Database,
  photosBucket: R2Bucket,
  params: {
    logId: number;
    adminUserId: string;
    reviewNotes: string | null;
  },
): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  const log = await db
    .prepare(`SELECT id, contentType, contentId FROM ContentModerationLogs WHERE id = ? LIMIT 1`)
    .bind(params.logId)
    .first<{ id: number; contentType: ModerationContentType; contentId: number | null }>();

  if (!log) {
    return { ok: false, error: "Moderation log entry not found." };
  }
  if (log.contentId == null) {
    return { ok: false, error: "This log entry has no linked live content to delete." };
  }

  let deleted = false;
  if (log.contentType === "review" || log.contentType === "shop_submission") {
    const outcome = await deleteReviewAsAdmin(db, Number(log.contentId));
    if (outcome.deleted) {
      await deleteR2Objects(photosBucket, outcome.removedR2Keys);
      deleted = true;
    }
  } else {
    return { ok: false, error: `Direct takedown is not supported for ${log.contentType}.` };
  }

  await updateModerationHumanReview(db, {
    id: params.logId,
    status: "confirmed_violation",
    adminUserId: params.adminUserId,
    reviewNotes: params.reviewNotes ?? (deleted ? "Content removed by admin." : "Content already deleted."),
  });

  return {
    ok: true,
    message: deleted
      ? "Removed live content and marked as confirmed violation."
      : "Live content was already removed; marked as confirmed violation.",
  };
}
