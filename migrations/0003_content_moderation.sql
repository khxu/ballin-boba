-- AI content moderation classification logs powered by Cloudflare Workers AI
-- (@cf/cloudflare/clef-flash). Stores both normalized scalar scores for SQL
-- analytics and the lossless JSON response payload, plus human-review verdicts
-- for threshold calibration.

CREATE TABLE IF NOT EXISTS ContentModerationLogs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,

  -- Submission context
  contentType TEXT NOT NULL CHECK (contentType IN (
    'review',
    'shop_submission',
    'user_profile',
    'contact_message'
  )),
  action TEXT NOT NULL CHECK (action IN ('create', 'update')),
  contentId INTEGER,
  parentId INTEGER,
  userId TEXT REFERENCES user(id) ON DELETE SET NULL,
  contentSnapshot TEXT NOT NULL,
  contentHash TEXT NOT NULL,
  photoCount INTEGER NOT NULL DEFAULT 0,
  photosEvaluated INTEGER NOT NULL DEFAULT 0,

  -- Model execution metadata
  model TEXT NOT NULL,
  schemaVersion TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'enforce' CHECK (mode IN ('enforce', 'shadow', 'off')),
  status TEXT NOT NULL CHECK (status IN ('ok', 'error', 'skipped')),
  errorMessage TEXT,
  latencyMs INTEGER,

  -- Policy outcome
  decision TEXT NOT NULL CHECK (decision IN ('allow', 'flag', 'block')),
  decisionReasons TEXT,
  maxRiskScore REAL,

  -- First-class safety probabilities (0.0 to 1.0)
  isSpam REAL,
  isHarassment REAL,
  isHateSpeech REAL,
  isSexualOrNsfw REAL,
  isViolenceOrThreats REAL,
  isOffTopic REAL,
  isPromptInjection REAL,
  hasPiiOrDoxxing REAL,

  -- First-class analytical signals
  isConstructive REAL,
  hasFoodSafetyConcern REAL,
  isSuspectedShill REAL,
  sentiment TEXT,
  sentimentConfidence REAL,
  contentTone TEXT,
  contentToneConfidence REAL,

  -- Lossless structured output for future analysis & schema updates
  answersJson TEXT,

  -- Human review feedback loop for precision/recall & threshold tuning
  humanReviewStatus TEXT NOT NULL DEFAULT 'unreviewed'
    CHECK (humanReviewStatus IN ('unreviewed', 'confirmed_safe', 'confirmed_violation', 'dismissed')),
  reviewedByUserId TEXT REFERENCES user(id) ON DELETE SET NULL,
  reviewedAt TEXT,
  reviewNotes TEXT CHECK (reviewNotes IS NULL OR length(reviewNotes) <= 1000),

  createdAt TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS ContentModerationLogs_by_decision_created
  ON ContentModerationLogs (decision, createdAt DESC, id DESC);

CREATE INDEX IF NOT EXISTS ContentModerationLogs_by_review_queue
  ON ContentModerationLogs (humanReviewStatus, decision, createdAt DESC, id DESC);

CREATE INDEX IF NOT EXISTS ContentModerationLogs_by_content
  ON ContentModerationLogs (contentType, contentId, createdAt DESC);

CREATE INDEX IF NOT EXISTS ContentModerationLogs_by_user
  ON ContentModerationLogs (userId, createdAt DESC);

CREATE INDEX IF NOT EXISTS ContentModerationLogs_by_created
  ON ContentModerationLogs (createdAt DESC, id DESC);
