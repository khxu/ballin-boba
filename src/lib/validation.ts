import { isValidYmd, maxAllowedVisitedAt } from "./dates.ts";
import {
  buildConfigKey,
  type DrinkSizeKey,
  type IceLevelKey,
  isValidDrinkSize,
  isValidIceLevel,
  isValidMilkType,
  isValidSweetnessPct,
  MAX_CUSTOM_TOPPINGS_LENGTH,
  MAX_TOPPINGS_PER_DRINK,
  type MilkTypeKey,
  normalizeToppings,
  parseToppingsJson,
  splitKnownAndCustomToppings,
  type SweetnessPct,
} from "./drink-config.ts";
import { METRICS, NOT_APPLICABLE_VALUE, SCORE_MAX, SCORE_MIN } from "./metrics.ts";

/**
 * Review form validation for Ballin Boba.
 *
 * Returns parsed values alongside field errors so failed submissions never lose
 * the user's selections.
 */

export const MAX_REVIEW_LENGTH = 2000;
export const MAX_PRICE_CENTS = 100000; // $1,000.00 upper sanity bound

export type FieldErrors = Record<string, string>;

export interface ReviewInput {
  visitedAt: string;
  sweetnessPct: SweetnessPct | null;
  milkType: MilkTypeKey | "";
  selectedToppings: string[];
  customToppings: string;
  toppings: string[];
  configKey: string;
  iceLevel: IceLevelKey | "";
  drinkSize: DrinkSizeKey | "";
  price: string;
  priceCents: number | null;
  review: string | null;
  ratings: Record<string, number | null>;
}

export interface ValidationResult {
  ok: boolean;
  input: ReviewInput;
  errors: FieldErrors;
}

export function parsePriceToCents(raw: string): { ok: true; cents: number | null } | { ok: false; error: string } {
  const trimmed = raw.trim().replace(/^\$/, "").trim();
  if (!trimmed) return { ok: true, cents: null };

  if (!/^\d+(?:\.\d{1,2})?$/.test(trimmed)) {
    return { ok: false, error: "Enter a valid dollar amount (e.g. 6.75)." };
  }
  const cents = Math.round(Number(trimmed) * 100);
  if (!Number.isInteger(cents) || cents <= 0 || cents > MAX_PRICE_CENTS) {
    return { ok: false, error: "Price must be between $0.01 and $1,000.00." };
  }
  return { ok: true, cents };
}

export function validateReview(
  form: FormData,
  options: {
    maxDate?: string;
    milkApplicable?: boolean;
  } = {},
): ValidationResult {
  const maxDate = options.maxDate ?? maxAllowedVisitedAt();
  const milkApplicable = options.milkApplicable ?? true;
  const errors: FieldErrors = {};

  // 1. Visit date
  const visitedAt = String(form.get("visitedAt") ?? "").trim();
  if (!visitedAt) {
    errors.visitedAt = "Choose the date you visited.";
  } else if (!isValidYmd(visitedAt)) {
    errors.visitedAt = "Enter a valid date (YYYY-MM-DD).";
  } else if (visitedAt > maxDate) {
    errors.visitedAt = "Visit date cannot be in the future.";
  }

  // 2. Sweetness % (REQUIRED — segregating axis)
  const rawSweetness = String(form.get("sweetnessPct") ?? "").trim();
  let sweetnessPct: SweetnessPct | null = null;
  if (!rawSweetness) {
    errors.sweetnessPct = "Select the sweetness percentage you ordered.";
  } else {
    const parsed = Number(rawSweetness);
    if (!Number.isInteger(parsed) || !isValidSweetnessPct(parsed)) {
      errors.sweetnessPct = "Choose a valid sweetness percentage.";
    } else {
      sweetnessPct = parsed;
    }
  }

  // 3. Milk type (REQUIRED when milkApplicable; defaults to 'none' for non-milk drinks)
  const rawMilk = String(form.get("milkType") ?? "").trim();
  let milkType: MilkTypeKey | "" = "";
  if (!rawMilk) {
    if (milkApplicable) {
      errors.milkType = "Select the milk type (or choose No milk / N/A).";
    } else {
      milkType = "none";
    }
  } else if (!isValidMilkType(rawMilk)) {
    errors.milkType = "Choose a valid milk type.";
  } else {
    milkType = rawMilk;
  }

  // 4. Toppings (segregating axis — canonicalized, order-independent)
  const rawSelectedToppings = form
    .getAll("toppings")
    .map((v) => String(v ?? "").trim())
    .filter(Boolean);
  const customToppings = String(form.get("customToppings") ?? "").trim();
  if (customToppings.length > MAX_CUSTOM_TOPPINGS_LENGTH) {
    errors.toppings = `Keep custom toppings under ${MAX_CUSTOM_TOPPINGS_LENGTH} characters.`;
  }
  const toppings = normalizeToppings(rawSelectedToppings, customToppings);
  if (toppings.length > MAX_TOPPINGS_PER_DRINK) {
    errors.toppings = `Select up to ${MAX_TOPPINGS_PER_DRINK} toppings per drink.`;
  }

  const configKey = sweetnessPct !== null && milkType !== ""
    ? buildConfigKey(sweetnessPct, milkType, toppings)
    : "";

  // 5. Optional non-segregating visit metadata: ice level & cup size
  const rawIce = String(form.get("iceLevel") ?? "").trim();
  let iceLevel: IceLevelKey | "" = "";
  if (rawIce) {
    if (isValidIceLevel(rawIce)) {
      iceLevel = rawIce;
    } else {
      errors.iceLevel = "Choose a valid ice level.";
    }
  }

  const rawSize = String(form.get("drinkSize") ?? "").trim();
  let drinkSize: DrinkSizeKey | "" = "";
  if (rawSize) {
    if (isValidDrinkSize(rawSize)) {
      drinkSize = rawSize;
    } else {
      errors.drinkSize = "Choose a valid cup size.";
    }
  }

  // 6. Optional price
  const price = String(form.get("price") ?? "").trim();
  const priceCheck = parsePriceToCents(price);
  let priceCents: number | null = null;
  if (!priceCheck.ok) {
    errors.price = priceCheck.error;
  } else {
    priceCents = priceCheck.cents;
  }

  // 7. 9 rating dimensions
  const ratings: Record<string, number | null> = {};
  for (const metric of METRICS) {
    const raw = String(form.get(metric.key) ?? "").trim();
    if (!raw || raw === NOT_APPLICABLE_VALUE) {
      if (metric.optional) {
        ratings[metric.key] = null;
      } else {
        errors[metric.key] = `Pick a score from ${SCORE_MIN} to ${SCORE_MAX}.`;
      }
      continue;
    }

    const parsed = Number(raw);
    if (!Number.isInteger(parsed) || parsed < SCORE_MIN || parsed > SCORE_MAX) {
      errors[metric.key] = `Score must be a whole number from ${SCORE_MIN} to ${SCORE_MAX}.`;
    } else {
      ratings[metric.key] = parsed;
    }
  }

  // 8. Optional review notes
  const rawReview = String(form.get("review") ?? "").trim();
  let review: string | null = rawReview || null;
  if (review && review.length > MAX_REVIEW_LENGTH) {
    errors.review = `Keep written notes under ${MAX_REVIEW_LENGTH} characters.`;
  }

  return {
    ok: Object.keys(errors).length === 0,
    input: {
      visitedAt,
      sweetnessPct,
      milkType,
      selectedToppings: rawSelectedToppings,
      customToppings,
      toppings,
      configKey,
      iceLevel,
      drinkSize,
      price,
      priceCents,
      review,
      ratings,
    },
    errors,
  };
}

/** Converts an existing DB review row back into form values for edit or pre-fill. */
export function reviewToInput(row: Record<string, unknown>): ReviewInput {
  const toppings = parseToppingsJson(String(row.toppingsJson ?? "[]"));
  const { selected, customText } = splitKnownAndCustomToppings(toppings);
  const rawSweetness = Number(row.sweetnessPct);
  const sweetnessPct: SweetnessPct | null = isValidSweetnessPct(rawSweetness) ? rawSweetness : null;
  const rawMilk = String(row.milkType ?? "");
  const milkType: MilkTypeKey | "" = isValidMilkType(rawMilk) ? rawMilk : "";
  const rawIce = String(row.iceLevel ?? "");
  const iceLevel: IceLevelKey | "" = isValidIceLevel(rawIce) ? rawIce : "";
  const rawSize = String(row.drinkSize ?? "");
  const drinkSize: DrinkSizeKey | "" = isValidDrinkSize(rawSize) ? rawSize : "";
  const priceCents = row.priceCents != null ? Number(row.priceCents) : null;

  const ratings: Record<string, number | null> = {};
  for (const metric of METRICS) {
    const val = row[metric.key];
    ratings[metric.key] = val == null ? null : Number(val);
  }

  return {
    visitedAt: String(row.visitedAt ?? ""),
    sweetnessPct,
    milkType,
    selectedToppings: selected,
    customToppings: customText,
    toppings,
    configKey: String(row.configKey ?? ""),
    iceLevel,
    drinkSize,
    price: priceCents != null ? (priceCents / 100).toFixed(2) : "",
    priceCents,
    review: row.review == null ? null : String(row.review),
    ratings,
  };
}
