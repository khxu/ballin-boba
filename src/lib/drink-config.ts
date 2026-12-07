/**
 * Drink order configuration: the three segregating axes (Sweetness %, Milk Type,
 * and Toppings) plus optional non-segregating visit metadata (Ice Level, Size).
 *
 * Reviews, duplicate-visit guards, and aggregate snapshots are strictly
 * segregated by `configKey`:
 *   `s=<sweetnessPct>|m=<milkType>|t=<sorted-toppings-or-none>`
 */

export const SWEETNESS_LEVELS = [0, 25, 30, 50, 70, 75, 100] as const;
export type SweetnessPct = (typeof SWEETNESS_LEVELS)[number];

export function isValidSweetnessPct(value: number): value is SweetnessPct {
  return (SWEETNESS_LEVELS as readonly number[]).includes(value);
}

export function formatSweetness(pct: number): string {
  return `${pct}% sweet`;
}

export type MilkTypeKey =
  | "none"
  | "whole"
  | "non-dairy"
  | "oat"
  | "almond"
  | "soy"
  | "coconut"
  | "lactose-free"
  | "condensed";

export interface MilkTypeMeta {
  key: MilkTypeKey;
  label: string;
  shortLabel: string;
}

export const MILK_TYPE_ORDER: readonly MilkTypeKey[] = [
  "whole",
  "non-dairy",
  "oat",
  "almond",
  "soy",
  "coconut",
  "lactose-free",
  "condensed",
  "none",
] as const;

export const MILK_TYPES: Record<MilkTypeKey, MilkTypeMeta> = {
  whole: { key: "whole", label: "Whole milk", shortLabel: "Whole milk" },
  "non-dairy": { key: "non-dairy", label: "House non-dairy creamer", shortLabel: "Non-dairy creamer" },
  oat: { key: "oat", label: "Oat milk", shortLabel: "Oat milk" },
  almond: { key: "almond", label: "Almond milk", shortLabel: "Almond milk" },
  soy: { key: "soy", label: "Soy milk", shortLabel: "Soy milk" },
  coconut: { key: "coconut", label: "Coconut milk", shortLabel: "Coconut milk" },
  "lactose-free": { key: "lactose-free", label: "Lactose-free milk", shortLabel: "Lactose-free" },
  condensed: { key: "condensed", label: "Condensed / evaporated milk", shortLabel: "Condensed milk" },
  none: { key: "none", label: "No milk / N/A", shortLabel: "No milk" },
};

export function isValidMilkType(value: string | null | undefined): value is MilkTypeKey {
  if (!value) return false;
  return value in MILK_TYPES;
}

export function milkTypeLabel(key: string): string {
  return isValidMilkType(key) ? MILK_TYPES[key].shortLabel : key;
}

export interface ToppingMeta {
  slug: string;
  label: string;
}

export const CANONICAL_TOPPINGS: readonly ToppingMeta[] = [
  { slug: "boba", label: "Boba (Tapioca)" },
  { slug: "brown-sugar-boba", label: "Brown Sugar Boba" },
  { slug: "crystal-boba", label: "Crystal Boba" },
  { slug: "pudding", label: "Egg Pudding" },
  { slug: "grass-jelly", label: "Grass Jelly" },
  { slug: "cheese-foam", label: "Cheese Foam" },
  { slug: "aloe-vera", label: "Aloe Vera" },
  { slug: "lychee-jelly", label: "Lychee / Coconut Jelly" },
  { slug: "red-bean", label: "Red Bean" },
  { slug: "taro-balls", label: "Taro Balls" },
  { slug: "sago", label: "Sago" },
  { slug: "aiyu-jelly", label: "Aiyu Jelly" },
  { slug: "popping-boba", label: "Popping Boba" },
] as const;

const CANONICAL_TOPPING_MAP = new Map<string, string>(
  CANONICAL_TOPPINGS.map((t) => [t.slug, t.label]),
);

const TOPPING_SYNONYMS: Record<string, string> = {
  "tapioca": "boba",
  "tapioca-pearls": "boba",
  "tapioca-boba": "boba",
  "pearls": "boba",
  "honey-boba": "boba",
  "black-boba": "boba",
  "agar-boba": "crystal-boba",
  "white-pearls": "crystal-boba",
  "egg-pudding": "pudding",
  "custard-pudding": "pudding",
  "herbal-jelly": "grass-jelly",
  "sea-salt-foam": "cheese-foam",
  "cream-foam": "cheese-foam",
  "salted-cheese": "cheese-foam",
  "aloe": "aloe-vera",
  "coconut-jelly": "lychee-jelly",
  "nata-de-coco": "lychee-jelly",
  "mini-taro-balls": "taro-balls",
};

export const MAX_TOPPINGS_PER_DRINK = 6;
export const MAX_CUSTOM_TOPPINGS_LENGTH = 120;

export function slugifyTopping(raw: string): string {
  const base = raw
    .trim()
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  if (!base || base === "none" || base === "no-toppings" || base === "no-topping") return "";
  return TOPPING_SYNONYMS[base] ?? base;
}

/**
 * Normalizes checked topping slugs + optional comma-separated custom toppings
 * into a deduplicated, alphabetically sorted array so topping order never
 * fragments drink orders.
 */
export function normalizeToppings(
  selectedSlugs: string[],
  customInput = "",
): string[] {
  const set = new Set<string>();
  for (const raw of selectedSlugs) {
    const slug = slugifyTopping(raw);
    if (slug) set.add(slug);
  }
  if (customInput.trim()) {
    for (const part of customInput.split(/[,+;/]+/)) {
      const slug = slugifyTopping(part);
      if (slug) set.add(slug);
    }
  }
  return [...set].sort((a, b) => a.localeCompare(b));
}

export function toppingLabel(slug: string): string {
  const known = CANONICAL_TOPPING_MAP.get(slug);
  if (known) return known;
  return slug
    .split("-")
    .filter(Boolean)
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join(" ");
}

export function formatToppingsList(toppings: readonly string[]): string {
  if (toppings.length === 0) return "No toppings";
  return toppings.map(toppingLabel).join(" + ");
}

export function parseToppingsJson(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return normalizeToppings(parsed.map((item) => String(item ?? "")));
  } catch {
    return [];
  }
}

export interface DrinkOrderConfig {
  sweetnessPct: SweetnessPct;
  milkType: MilkTypeKey;
  toppings: string[];
  configKey: string;
}

export function buildConfigKey(
  sweetnessPct: number,
  milkType: MilkTypeKey,
  toppings: readonly string[],
): string {
  const sorted = [...new Set(toppings.map(slugifyTopping).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b)
  );
  const tPart = sorted.length > 0 ? sorted.join(",") : "none";
  return `s=${sweetnessPct}|m=${milkType}|t=${tPart}`;
}

export function parseConfigKey(raw: string | null | undefined): DrinkOrderConfig | null {
  if (!raw) return null;
  const match = raw.trim().match(/^s=(\d+)\|m=([a-z-]+)\|t=([a-z0-9,-]+)$/);
  if (!match) return null;
  const sweetness = Number(match[1]);
  const milk = match[2];
  const rawToppings = match[3];
  if (!isValidSweetnessPct(sweetness) || !isValidMilkType(milk)) return null;
  const toppings = rawToppings === "none"
    ? []
    : normalizeToppings(rawToppings.split(","));
  return {
    sweetnessPct: sweetness,
    milkType: milk,
    toppings,
    configKey: buildConfigKey(sweetness, milk, toppings),
  };
}

export function formatOrderLabel(
  sweetnessPct: number,
  milkType: string,
  toppings: readonly string[],
): string {
  const parts = [formatSweetness(sweetnessPct)];
  if (milkType !== "none") {
    parts.push(milkTypeLabel(milkType));
  } else {
    parts.push("No milk");
  }
  parts.push(formatToppingsList(toppings));
  return parts.join(" · ");
}

export function splitKnownAndCustomToppings(toppings: readonly string[]): {
  selected: string[];
  customText: string;
} {
  const selected: string[] = [];
  const custom: string[] = [];
  for (const slug of toppings) {
    if (CANONICAL_TOPPING_MAP.has(slug)) {
      selected.push(slug);
    } else {
      custom.push(toppingLabel(slug));
    }
  }
  return { selected, customText: custom.join(", ") };
}

// ---- Optional non-segregating visit metadata --------------------------------

export type IceLevelKey = "hot" | "no-ice" | "less-ice" | "regular-ice" | "extra-ice";

export const ICE_LEVEL_ORDER: readonly IceLevelKey[] = [
  "less-ice",
  "regular-ice",
  "no-ice",
  "extra-ice",
  "hot",
] as const;

export const ICE_LEVELS: Record<IceLevelKey, string> = {
  "less-ice": "Less ice",
  "regular-ice": "Regular ice",
  "no-ice": "No ice",
  "extra-ice": "Extra ice",
  hot: "Hot / Warm",
};

export function isValidIceLevel(value: string | null | undefined): value is IceLevelKey {
  if (!value) return false;
  return value in ICE_LEVELS;
}

export function iceLevelLabel(key: string | null | undefined): string | null {
  return isValidIceLevel(key) ? ICE_LEVELS[key] : null;
}

export type DrinkSizeKey = "small" | "regular" | "large";

export const DRINK_SIZE_ORDER: readonly DrinkSizeKey[] = ["small", "regular", "large"] as const;

export const DRINK_SIZES: Record<DrinkSizeKey, string> = {
  small: "Small",
  regular: "Regular",
  large: "Large",
};

export function isValidDrinkSize(value: string | null | undefined): value is DrinkSizeKey {
  if (!value) return false;
  return value in DRINK_SIZES;
}

export function drinkSizeLabel(key: string | null | undefined): string | null {
  return isValidDrinkSize(key) ? DRINK_SIZES[key] : null;
}
