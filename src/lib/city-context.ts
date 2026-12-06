import type { Context } from "hono";
import {
  type CityWithStats,
  DEFAULT_CITY_SLUG,
  listCitiesWithStats,
} from "../db/cities.ts";
import type { AppEnv } from "../types.ts";

/**
 * Per-request active city resolution and `bb_city` cookie persistence.
 *
 * Precedence:
 *   1. Valid `bb_city` cookie matching an existing city
 *   2. Default city (`san-francisco`), or first available city
 */

export const CITY_COOKIE_NAME = "bb_city";
const CITY_COOKIE_MAX_AGE = 60 * 60 * 24 * 365; // 1 year

export function readCityCookie(cookieHeader: string | null): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const trimmed = part.trim();
    if (!trimmed.startsWith(`${CITY_COOKIE_NAME}=`)) continue;
    const raw = trimmed.slice(CITY_COOKIE_NAME.length + 1).trim();
    if (!raw) return null;
    try {
      const decoded = decodeURIComponent(raw).toLowerCase();
      return /^[a-z0-9-]+$/.test(decoded) ? decoded : null;
    } catch {
      return null;
    }
  }
  return null;
}

export function setCityCookie(c: Context<AppEnv>, slug: string): void {
  const isHttps = new URL(c.req.url).protocol === "https:";
  const secure = isHttps ? "; Secure" : "";
  c.header(
    "Set-Cookie",
    `${CITY_COOKIE_NAME}=${encodeURIComponent(slug)}; Path=/; Max-Age=${CITY_COOKIE_MAX_AGE}; SameSite=Lax${secure}`,
    { append: true },
  );
}

export function cityMiddleware() {
  return async (c: Context<AppEnv>, next: () => Promise<void>) => {
    c.set("activeCity", null);
    c.set("cities", []);

    if (
      c.req.path.startsWith("/assets/") ||
      c.req.path.startsWith("/photos/") ||
      c.req.path.startsWith("/api/")
    ) {
      await next();
      return;
    }

    try {
      const cities = await listCitiesWithStats(c.env.DB);
      c.set("cities", cities);

      const cookieSlug = readCityCookie(c.req.header("cookie") ?? null);
      let active = cookieSlug ? cities.find((city) => city.slug === cookieSlug) ?? null : null;

      if (!active) {
        active =
          cities.find((city) => city.slug === DEFAULT_CITY_SLUG) ??
          cities[0] ??
          null;
      }

      c.set("activeCity", active);
    } catch (err) {
      console.error("Failed to resolve active city", err);
    }

    await next();
  };
}

export function getActiveCity(c: Context<AppEnv>): CityWithStats | null {
  return c.get("activeCity") ?? null;
}

export function getCities(c: Context<AppEnv>): CityWithStats[] {
  return c.get("cities") ?? [];
}
