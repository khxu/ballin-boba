/**
 * Normalized city domain helpers: slugging, alias resolution, and D1 queries
 * for multi-city boba shop discovery (defaulting to San Francisco).
 */

export const DEFAULT_CITY_SLUG = "san-francisco";
export const MAX_CITY_NAME_LENGTH = 80;
export const MAX_CITY_REGION_LENGTH = 60;

export interface City {
  id: number;
  name: string;
  slug: string;
  region: string | null;
  country: string | null;
}

export interface CityWithStats extends City {
  shopCount: number;
  drinkCount: number;
  reviewCount: number;
}

export interface CityInput {
  name: string;
  slug: string;
  region: string | null;
  country: string | null;
}

const RESERVED_CITY_SLUGS = new Set(["all", "new", "cities", "city"]);

const CITY_ALIASES: Record<string, CityInput> = {
  sf: { name: "San Francisco", slug: "san-francisco", region: "CA", country: "US" },
  "s-f": { name: "San Francisco", slug: "san-francisco", region: "CA", country: "US" },
  "san-fran": { name: "San Francisco", slug: "san-francisco", region: "CA", country: "US" },
  "san-francisco": { name: "San Francisco", slug: "san-francisco", region: "CA", country: "US" },
  berkeley: { name: "Berkeley", slug: "berkeley", region: "CA", country: "US" },
  oakland: { name: "Oakland", slug: "oakland", region: "CA", country: "US" },
  cupertino: { name: "Cupertino", slug: "cupertino", region: "CA", country: "US" },
  "san-jose": { name: "San Jose", slug: "san-jose", region: "CA", country: "US" },
  "san-mateo": { name: "San Mateo", slug: "san-mateo", region: "CA", country: "US" },
  "daly-city": { name: "Daly City", slug: "daly-city", region: "CA", country: "US" },
  "palo-alto": { name: "Palo Alto", slug: "palo-alto", region: "CA", country: "US" },
  nyc: { name: "New York", slug: "new-york", region: "NY", country: "US" },
  "new-york-city": { name: "New York", slug: "new-york", region: "NY", country: "US" },
  "new-york": { name: "New York", slug: "new-york", region: "NY", country: "US" },
  la: { name: "Los Angeles", slug: "los-angeles", region: "CA", country: "US" },
  "los-angeles": { name: "Los Angeles", slug: "los-angeles", region: "CA", country: "US" },
  sgv: { name: "San Gabriel Valley", slug: "san-gabriel-valley", region: "CA", country: "US" },
  irvine: { name: "Irvine", slug: "irvine", region: "CA", country: "US" },
  taipei: { name: "Taipei", slug: "taipei", region: null, country: "TW" },
  seattle: { name: "Seattle", slug: "seattle", region: "WA", country: "US" },
  chicago: { name: "Chicago", slug: "chicago", region: "IL", country: "US" },
  boston: { name: "Boston", slug: "boston", region: "MA", country: "US" },
  vancouver: { name: "Vancouver", slug: "vancouver", region: "BC", country: "CA" },
  toronto: { name: "Toronto", slug: "toronto", region: "ON", country: "CA" },
  tokyo: { name: "Tokyo", slug: "tokyo", region: null, country: "JP" },
  singapore: { name: "Singapore", slug: "singapore", region: null, country: "SG" },
  "hong-kong": { name: "Hong Kong", slug: "hong-kong", region: null, country: "HK" },
};

function slugifyAscii(text: string): string {
  return text
    .trim()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

export function formatCityLabel(city: { name: string; region?: string | null }): string {
  return city.region ? `${city.name}, ${city.region}` : city.name;
}

export function formatLocationLabel(
  neighborhood: string | null | undefined,
  cityName: string | null | undefined,
): string | null {
  const n = neighborhood?.trim();
  const c = cityName?.trim();
  if (n && c) return `${n} · ${c}`;
  return n || c || null;
}

export function normalizeCityInput(
  raw: string,
): { ok: true; value: CityInput } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: "Enter a city (e.g. San Francisco, CA)." };
  }
  if (trimmed.length > MAX_CITY_NAME_LENGTH + MAX_CITY_REGION_LENGTH + 4) {
    return { ok: false, error: "City name is too long." };
  }

  const wholeSlug = slugifyAscii(trimmed);
  if (wholeSlug && CITY_ALIASES[wholeSlug]) {
    return { ok: true, value: CITY_ALIASES[wholeSlug] };
  }

  const parts = trimmed.split(",").map((p) => p.trim()).filter(Boolean);
  const cityName = parts[0] ?? "";
  const region = parts[1] ? parts[1].slice(0, MAX_CITY_REGION_LENGTH) : null;
  const country = parts[2] ? parts[2].slice(0, MAX_CITY_REGION_LENGTH) : null;

  if (!cityName || cityName.length > MAX_CITY_NAME_LENGTH) {
    return { ok: false, error: "Enter a valid city name." };
  }

  const baseSlug = slugifyAscii(cityName);
  if (!baseSlug) {
    return { ok: false, error: "Use letters or numbers in the city name." };
  }

  if (CITY_ALIASES[baseSlug] && (!region || region.toUpperCase() === CITY_ALIASES[baseSlug].region)) {
    return { ok: true, value: CITY_ALIASES[baseSlug] };
  }

  const slug = RESERVED_CITY_SLUGS.has(baseSlug) ? `${baseSlug}-city` : baseSlug;
  return {
    ok: true,
    value: {
      name: cityName,
      slug,
      region,
      country,
    },
  };
}

export async function listCitiesWithStats(db: D1Database): Promise<CityWithStats[]> {
  const { results } = await db
    .prepare(`
      SELECT
        c.id,
        c.name,
        c.slug,
        c.region,
        c.country,
        COUNT(DISTINCT s.id) AS shopCount,
        COUNT(DISTINCT d.id) AS drinkCount,
        COUNT(DISTINCT r.id) AS reviewCount
      FROM Cities c
      LEFT JOIN Shops s ON s.cityId = c.id
      LEFT JOIN Drinks d ON d.shopId = s.id
      LEFT JOIN DrinkReviews r ON r.drinkId = d.id
      GROUP BY c.id
      ORDER BY
        CASE WHEN c.slug = ? THEN 0 ELSE 1 END,
        shopCount DESC,
        c.name COLLATE NOCASE ASC
    `)
    .bind(DEFAULT_CITY_SLUG)
    .all<Record<string, unknown>>();

  return results.map((row) => ({
    id: Number(row.id),
    name: String(row.name),
    slug: String(row.slug),
    region: row.region == null ? null : String(row.region),
    country: row.country == null ? null : String(row.country),
    shopCount: Number(row.shopCount ?? 0),
    drinkCount: Number(row.drinkCount ?? 0),
    reviewCount: Number(row.reviewCount ?? 0),
  }));
}

export async function getCityBySlug(db: D1Database, slug: string): Promise<CityWithStats | null> {
  const normalized = slug.trim().toLowerCase();
  if (!normalized) return null;
  const row = await db
    .prepare(`
      SELECT
        c.id,
        c.name,
        c.slug,
        c.region,
        c.country,
        COUNT(DISTINCT s.id) AS shopCount,
        COUNT(DISTINCT d.id) AS drinkCount,
        COUNT(DISTINCT r.id) AS reviewCount
      FROM Cities c
      LEFT JOIN Shops s ON s.cityId = c.id
      LEFT JOIN Drinks d ON d.shopId = s.id
      LEFT JOIN DrinkReviews r ON r.drinkId = d.id
      WHERE c.slug = ?
      GROUP BY c.id
      LIMIT 1
    `)
    .bind(normalized)
    .first<Record<string, unknown>>();

  if (!row) return null;
  return {
    id: Number(row.id),
    name: String(row.name),
    slug: String(row.slug),
    region: row.region == null ? null : String(row.region),
    country: row.country == null ? null : String(row.country),
    shopCount: Number(row.shopCount ?? 0),
    drinkCount: Number(row.drinkCount ?? 0),
    reviewCount: Number(row.reviewCount ?? 0),
  };
}

export async function findOrCreateCity(db: D1Database, input: CityInput): Promise<City> {
  await db
    .prepare(`
      INSERT INTO Cities (name, slug, region, country)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(slug) DO UPDATE SET
        region = COALESCE(NULLIF(TRIM(Cities.region), ''), excluded.region),
        country = COALESCE(NULLIF(TRIM(Cities.country), ''), excluded.country),
        updatedAt = datetime('now')
    `)
    .bind(input.name, input.slug, input.region, input.country)
    .run();

  const city = await db
    .prepare(`SELECT id, name, slug, region, country FROM Cities WHERE slug = ? LIMIT 1`)
    .bind(input.slug)
    .first<Record<string, unknown>>();

  if (!city) {
    throw new Error(`Failed to resolve city "${input.slug}".`);
  }

  return {
    id: Number(city.id),
    name: String(city.name),
    slug: String(city.slug),
    region: city.region == null ? null : String(city.region),
    country: city.country == null ? null : String(city.country),
  };
}
