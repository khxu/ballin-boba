-- Initial Ballin Boba schema (Better Auth tables + core boba review tables)
-- Timestamps on Better Auth tables are ISO-8601 TEXT strings.

CREATE TABLE IF NOT EXISTS user (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL UNIQUE,
  emailVerified INTEGER NOT NULL DEFAULT 0,
  image TEXT,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS session (
  id TEXT PRIMARY KEY,
  userId TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  expiresAt TEXT NOT NULL,
  ipAddress TEXT,
  userAgent TEXT,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS account (
  id TEXT PRIMARY KEY,
  userId TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  accountId TEXT NOT NULL,
  providerId TEXT NOT NULL,
  accessToken TEXT,
  refreshToken TEXT,
  accessTokenExpiresAt TEXT,
  refreshTokenExpiresAt TEXT,
  scope TEXT,
  idToken TEXT,
  password TEXT,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS verification (
  id TEXT PRIMARY KEY,
  identifier TEXT NOT NULL,
  value TEXT NOT NULL,
  expiresAt TEXT NOT NULL,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS Cities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
  slug TEXT NOT NULL UNIQUE,
  region TEXT CHECK (region IS NULL OR length(region) <= 60),
  country TEXT CHECK (country IS NULL OR length(country) <= 60),
  createdAt TEXT NOT NULL DEFAULT (datetime('now')),
  updatedAt TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Seed San Francisco as the default city.
INSERT OR IGNORE INTO Cities (name, slug, region, country)
VALUES ('San Francisco', 'san-francisco', 'CA', 'US');

CREATE TABLE IF NOT EXISTS Shops (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  cityId INTEGER NOT NULL REFERENCES Cities(id),
  address TEXT,
  neighborhood TEXT,
  latitude REAL,
  longitude REAL,
  createdAt TEXT NOT NULL DEFAULT (datetime('now')),
  updatedAt TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS Shops_by_city
  ON Shops (cityId, name COLLATE NOCASE);

CREATE TABLE IF NOT EXISTS Drinks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  description TEXT,
  drinkType TEXT NOT NULL DEFAULT 'milk-tea',
  milkApplicable INTEGER NOT NULL DEFAULT 1 CHECK (milkApplicable IN (0, 1)),
  shopId INTEGER NOT NULL REFERENCES Shops(id),
  createdAt TEXT NOT NULL DEFAULT (datetime('now')),
  updatedAt TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS Drinks_slug_per_shop ON Drinks (slug, shopId);
CREATE INDEX IF NOT EXISTS Drinks_by_shop ON Drinks (shopId);

-- One visit review for a specific drink build (`configKey` = sweetness % + milk type + sorted toppings).
CREATE TABLE IF NOT EXISTS DrinkReviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  drinkId INTEGER NOT NULL REFERENCES Drinks(id),
  shopId INTEGER NOT NULL REFERENCES Shops(id),
  userId TEXT NOT NULL REFERENCES user(id),
  visitedAt TEXT NOT NULL,
  configKey TEXT NOT NULL,
  sweetnessPct INTEGER NOT NULL CHECK (sweetnessPct IN (0, 25, 30, 50, 70, 75, 100)),
  milkType TEXT NOT NULL,
  toppingsJson TEXT NOT NULL DEFAULT '[]',
  iceLevel TEXT,
  drinkSize TEXT,
  review TEXT,
  baseFlavor INTEGER NOT NULL CHECK (baseFlavor BETWEEN 1 AND 10),
  sweetnessBalance INTEGER NOT NULL CHECK (sweetnessBalance BETWEEN 1 AND 10),
  mouthfeel INTEGER NOT NULL CHECK (mouthfeel BETWEEN 1 AND 10),
  flavorHarmony INTEGER NOT NULL CHECK (flavorHarmony BETWEEN 1 AND 10),
  bobaTexture INTEGER CHECK (bobaTexture IS NULL OR bobaTexture BETWEEN 1 AND 10),
  bobaFlavor INTEGER CHECK (bobaFlavor IS NULL OR bobaFlavor BETWEEN 1 AND 10),
  toppingQuality INTEGER CHECK (toppingQuality IS NULL OR toppingQuality BETWEEN 1 AND 10),
  valueForPrice INTEGER NOT NULL CHECK (valueForPrice BETWEEN 1 AND 10),
  overall INTEGER NOT NULL CHECK (overall BETWEEN 1 AND 10),
  createdAt TEXT NOT NULL DEFAULT (datetime('now')),
  updatedAt TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS DrinkReviews_one_per_build_visit
  ON DrinkReviews (drinkId, configKey, userId, visitedAt);
CREATE INDEX IF NOT EXISTS DrinkReviews_by_drink_config
  ON DrinkReviews (drinkId, configKey, visitedAt DESC, createdAt DESC, id DESC);
CREATE INDEX IF NOT EXISTS DrinkReviews_by_drink
  ON DrinkReviews (drinkId, visitedAt DESC, createdAt DESC, id DESC);
CREATE INDEX IF NOT EXISTS DrinkReviews_by_shop
  ON DrinkReviews (shopId, visitedAt DESC);

-- User-uploaded review photos stored in Cloudflare R2 (`PHOTOS` binding).
CREATE TABLE IF NOT EXISTS ReviewPhotos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reviewId INTEGER NOT NULL REFERENCES DrinkReviews(id) ON DELETE CASCADE,
  userId TEXT NOT NULL REFERENCES user(id),
  r2Key TEXT NOT NULL UNIQUE,
  contentType TEXT NOT NULL,
  byteSize INTEGER NOT NULL CHECK (byteSize > 0 AND byteSize <= 5242880),
  position INTEGER NOT NULL DEFAULT 0 CHECK (position BETWEEN 0 AND 3),
  createdAt TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS ReviewPhotos_by_review
  ON ReviewPhotos (reviewId, position ASC, id ASC);

-- Historical drink pricing observations linked to reviews.
CREATE TABLE IF NOT EXISTS DrinkPriceHistory (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  drinkId INTEGER NOT NULL REFERENCES Drinks(id),
  reviewId INTEGER UNIQUE REFERENCES DrinkReviews(id) ON DELETE CASCADE,
  userId TEXT REFERENCES user(id),
  observedAt TEXT NOT NULL,
  priceCents INTEGER NOT NULL CHECK (priceCents > 0 AND priceCents <= 100000),
  drinkSize TEXT,
  createdAt TEXT NOT NULL DEFAULT (datetime('now')),
  updatedAt TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS DrinkPriceHistory_by_drink_date
  ON DrinkPriceHistory (drinkId, observedAt DESC, createdAt DESC, id DESC);

-- Pre-computed 1-10 histograms per (drinkId, configKey) per day.
-- Stored as one 10-element JSON array column per metric (9 metrics total).
CREATE TABLE IF NOT EXISTS DrinkReviewsAggregateSnapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  drinkId INTEGER NOT NULL REFERENCES Drinks(id),
  configKey TEXT NOT NULL,
  snapshot_date TEXT NOT NULL,
  reviewsCount INTEGER NOT NULL DEFAULT 0,
  reviewersCount INTEGER NOT NULL DEFAULT 0,
  baseFlavorCounts TEXT NOT NULL DEFAULT '[0,0,0,0,0,0,0,0,0,0]',
  sweetnessBalanceCounts TEXT NOT NULL DEFAULT '[0,0,0,0,0,0,0,0,0,0]',
  mouthfeelCounts TEXT NOT NULL DEFAULT '[0,0,0,0,0,0,0,0,0,0]',
  flavorHarmonyCounts TEXT NOT NULL DEFAULT '[0,0,0,0,0,0,0,0,0,0]',
  bobaTextureCounts TEXT NOT NULL DEFAULT '[0,0,0,0,0,0,0,0,0,0]',
  bobaFlavorCounts TEXT NOT NULL DEFAULT '[0,0,0,0,0,0,0,0,0,0]',
  toppingQualityCounts TEXT NOT NULL DEFAULT '[0,0,0,0,0,0,0,0,0,0]',
  valueForPriceCounts TEXT NOT NULL DEFAULT '[0,0,0,0,0,0,0,0,0,0]',
  overallCounts TEXT NOT NULL DEFAULT '[0,0,0,0,0,0,0,0,0,0]',
  createdAt TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS DrinkReviewsAggregateSnapshots_by_build_day
  ON DrinkReviewsAggregateSnapshots (drinkId, configKey, snapshot_date);
CREATE INDEX IF NOT EXISTS DrinkReviewsAggregateSnapshots_by_drink
  ON DrinkReviewsAggregateSnapshots (drinkId, snapshot_date DESC, id DESC);
