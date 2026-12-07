-- Per-IP rate-limiting table for public form submissions (/dmca and /contact).
-- Stores only a salted SHA-256 hash of the client IP (never the raw IP).
CREATE TABLE IF NOT EXISTS ContactRateLimits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ipHash TEXT NOT NULL,
  createdAt TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_contact_rate_limits_ip_created
  ON ContactRateLimits (ipHash, createdAt);
