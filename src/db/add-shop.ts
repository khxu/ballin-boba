import { maxAllowedVisitedAt, todayInAppZone } from "../lib/dates.ts";
import {
  defaultMilkApplicableForType,
  type DrinkTypeKey,
  inferDrinkType,
  isValidDrinkType,
} from "../lib/drink-types.ts";
import { type FieldErrors, type ReviewInput, validateReview } from "../lib/validation.ts";
import { RESERVED_SLUGS } from "./catalog.ts";
import { type CityInput, findOrCreateCity, normalizeCityInput } from "./cities.ts";

/**
 * Validation, slug generation, and D1 persistence helpers for adding a new
 * boba shop + drink and scoring its first drink order in one step (`/shops/new`).
 */

export const MAX_SHOP_NAME_LENGTH = 120;
export const MAX_ADDRESS_LENGTH = 200;
export const MAX_NEIGHBORHOOD_LENGTH = 80;
export const MAX_DRINK_NAME_LENGTH = 120;
export const MAX_DRINK_DESCRIPTION_LENGTH = 300;

export interface NewShopReviewInput {
  shopName: string;
  city: string;
  cityInput: CityInput | null;
  address: string;
  neighborhood: string;
  drinkName: string;
  drinkType: DrinkTypeKey | "";
  milkApplicable: boolean;
  drinkDescription: string;
  review: ReviewInput;
}

export interface NewShopValidationResult {
  ok: boolean;
  input: NewShopReviewInput;
  errors: FieldErrors;
}

function fnv1aSlugHash(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

export function slugify(text: string, fallbackPrefix = "item"): string {
  const trimmed = text.trim();
  const ascii = trimmed
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  if (ascii) return ascii;
  if (/[\p{L}\p{N}]/u.test(trimmed)) {
    return `${fallbackPrefix}-${fnv1aSlugHash(trimmed)}`;
  }
  return "";
}

export function shopSlugFromName(name: string, citySlug?: string): string {
  const base = slugify(name, "shop");
  if (!base) return "";
  if (RESERVED_SLUGS.has(base)) {
    return `${base}-${citySlug || "boba"}`;
  }
  return base;
}

export function drinkSlugFromName(name: string): string {
  return slugify(name, "drink");
}

export function emptyNewShopInput(prefill?: {
  shopName?: string;
  city?: string | null;
  address?: string | null;
  neighborhood?: string | null;
}): NewShopReviewInput {
  return {
    shopName: prefill?.shopName ?? "",
    city: prefill?.city ?? "",
    cityInput: null,
    address: prefill?.address ?? "",
    neighborhood: prefill?.neighborhood ?? "",
    drinkName: "",
    drinkType: "",
    milkApplicable: true,
    drinkDescription: "",
    review: {
      visitedAt: todayInAppZone(),
      sweetnessPct: null,
      milkType: "",
      selectedToppings: [],
      customToppings: "",
      toppings: [],
      configKey: "",
      iceLevel: "",
      drinkSize: "",
      price: "",
      priceCents: null,
      review: null,
      ratings: {},
    },
  };
}

export function validateNewShopAndReview(
  form: FormData,
  maxDate = maxAllowedVisitedAt(),
): NewShopValidationResult {
  const drinkName = String(form.get("drinkName") ?? "").trim();
  const rawDrinkType = String(form.get("drinkType") ?? "").trim();
  const drinkType: DrinkTypeKey | "" = isValidDrinkType(rawDrinkType) ? rawDrinkType : "";
  const drinkDescription = String(form.get("drinkDescription") ?? "").trim();
  const resolvedDrinkType: DrinkTypeKey = drinkType ||
    (drinkName ? inferDrinkType(drinkName, drinkDescription) : "milk-tea");

  const rawMilkFlag = String(form.get("milkApplicable") ?? "").trim();
  const milkApplicable = rawMilkFlag === "0"
    ? false
    : rawMilkFlag === "1"
    ? true
    : defaultMilkApplicableForType(resolvedDrinkType);

  const reviewCheck = validateReview(form, { maxDate, milkApplicable });
  const errors: FieldErrors = { ...reviewCheck.errors };

  const shopName = String(form.get("shopName") ?? "").trim();
  if (!shopName) {
    errors.shopName = "Enter the boba shop name.";
  } else if (shopName.length > MAX_SHOP_NAME_LENGTH) {
    errors.shopName = `Keep the shop name under ${MAX_SHOP_NAME_LENGTH} characters.`;
  } else if (!slugify(shopName)) {
    errors.shopName = "Use letters or numbers in the shop name.";
  }

  const city = String(form.get("city") ?? "").trim();
  const cityCheck = normalizeCityInput(city);
  let cityInput: CityInput | null = null;
  if (!cityCheck.ok) {
    errors.city = cityCheck.error;
  } else {
    cityInput = cityCheck.value;
  }

  const address = String(form.get("address") ?? "").trim();
  if (address.length > MAX_ADDRESS_LENGTH) {
    errors.address = `Keep the address under ${MAX_ADDRESS_LENGTH} characters.`;
  }

  const neighborhood = String(form.get("neighborhood") ?? "").trim();
  if (neighborhood.length > MAX_NEIGHBORHOOD_LENGTH) {
    errors.neighborhood = `Keep the neighborhood under ${MAX_NEIGHBORHOOD_LENGTH} characters.`;
  }

  if (!drinkName) {
    errors.drinkName = "Enter the drink name (e.g. Jasmine Milk Tea).";
  } else if (drinkName.length > MAX_DRINK_NAME_LENGTH) {
    errors.drinkName = `Keep the drink name under ${MAX_DRINK_NAME_LENGTH} characters.`;
  } else if (!drinkSlugFromName(drinkName)) {
    errors.drinkName = "Use letters or numbers in the drink name.";
  }

  if (drinkDescription.length > MAX_DRINK_DESCRIPTION_LENGTH) {
    errors.drinkDescription = `Keep the description under ${MAX_DRINK_DESCRIPTION_LENGTH} characters.`;
  }

  return {
    ok: Object.keys(errors).length === 0,
    input: {
      shopName,
      city,
      cityInput,
      address,
      neighborhood,
      drinkName,
      drinkType,
      milkApplicable,
      drinkDescription,
      review: reviewCheck.input,
    },
    errors,
  };
}

export interface ResolvedShopAndDrink {
  shopId: number;
  shopName: string;
  shopSlug: string;
  cityId: number;
  cityName: string;
  citySlug: string;
  drinkId: number;
  drinkName: string;
  drinkSlug: string;
}

async function resolveShopInCity(
  db: D1Database,
  name: string,
  cityId: number,
  citySlug: string,
  address: string,
  neighborhood: string,
): Promise<{ id: number; name: string; slug: string }> {
  const baseSlug = shopSlugFromName(name, citySlug);
  const candidates = [baseSlug];
  if (!baseSlug.endsWith(`-${citySlug}`)) {
    candidates.push(`${baseSlug}-${citySlug}`);
  }
  for (let i = 2; i <= 10; i++) {
    candidates.push(`${baseSlug}-${citySlug}-${i}`);
  }

  for (const candidate of candidates) {
    const existing = await db
      .prepare(`SELECT id, name, slug, cityId FROM Shops WHERE slug = ? LIMIT 1`)
      .bind(candidate)
      .first<{ id: number; name: string; slug: string; cityId: number }>();

    if (existing) {
      if (Number(existing.cityId) === cityId) {
        await db
          .prepare(`
            UPDATE Shops
            SET address = COALESCE(NULLIF(TRIM(address), ''), ?),
                neighborhood = COALESCE(NULLIF(TRIM(neighborhood), ''), ?),
                updatedAt = datetime('now')
            WHERE id = ?
          `)
          .bind(address || null, neighborhood || null, Number(existing.id))
          .run();
        return {
          id: Number(existing.id),
          name: String(existing.name),
          slug: String(existing.slug),
        };
      }
      continue;
    }

    await db
      .prepare(`
        INSERT INTO Shops (name, slug, cityId, address, neighborhood)
        VALUES (?, ?, ?, ?, ?)
      `)
      .bind(name, candidate, cityId, address || null, neighborhood || null)
      .run();

    const inserted = await db
      .prepare(`SELECT id, name, slug FROM Shops WHERE slug = ? LIMIT 1`)
      .bind(candidate)
      .first<{ id: number; name: string; slug: string }>();

    if (inserted) {
      return {
        id: Number(inserted.id),
        name: String(inserted.name),
        slug: String(inserted.slug),
      };
    }
  }

  throw new Error("Failed to resolve unique shop slug.");
}

export async function createOrFindShopAndDrink(
  db: D1Database,
  input: NewShopReviewInput,
): Promise<ResolvedShopAndDrink> {
  const cityCheck = input.cityInput
    ? { ok: true as const, value: input.cityInput }
    : normalizeCityInput(input.city);
  if (!cityCheck.ok) {
    throw new Error(cityCheck.error);
  }

  const city = await findOrCreateCity(db, cityCheck.value);
  const shop = await resolveShopInCity(
    db,
    input.shopName,
    city.id,
    city.slug,
    input.address,
    input.neighborhood,
  );
  const drinkSlug = drinkSlugFromName(input.drinkName);
  const resolvedDrinkType = input.drinkType ||
    inferDrinkType(input.drinkName, input.drinkDescription);

  await db
    .prepare(`
      INSERT INTO Drinks (name, slug, description, drinkType, milkApplicable, shopId)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(slug, shopId) DO UPDATE SET
        description = COALESCE(NULLIF(TRIM(Drinks.description), ''), excluded.description),
        drinkType = CASE WHEN ? != '' THEN excluded.drinkType ELSE Drinks.drinkType END,
        updatedAt = datetime('now')
    `)
    .bind(
      input.drinkName,
      drinkSlug,
      input.drinkDescription || null,
      resolvedDrinkType,
      input.milkApplicable ? 1 : 0,
      shop.id,
      input.drinkType,
    )
    .run();

  const drink = await db
    .prepare(`SELECT id, name, slug FROM Drinks WHERE slug = ? AND shopId = ? LIMIT 1`)
    .bind(drinkSlug, shop.id)
    .first<{ id: number; name: string; slug: string }>();

  if (!drink) {
    throw new Error("Failed to resolve drink after insert.");
  }

  return {
    shopId: shop.id,
    shopName: shop.name,
    shopSlug: shop.slug,
    cityId: city.id,
    cityName: city.name,
    citySlug: city.slug,
    drinkId: Number(drink.id),
    drinkName: String(drink.name),
    drinkSlug: String(drink.slug),
  };
}
