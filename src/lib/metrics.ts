/**
 * Single source of truth for Ballin Boba's 9 rating dimensions across 4 families.
 *
 * Every metric's `key` matches its column name on `DrinkReviews`, and its
 * aggregate histogram JSON array column on `DrinkReviewsAggregateSnapshots`
 * is `${key}Counts`.
 */

export type Category = "base" | "body" | "toppings" | "overall";

export interface Metric {
  key: string;
  label: string;
  category: Category;
  blurb: string;
  /** When true, drinkers may skip this dimension or mark it N/A. */
  optional?: boolean;
}

export const SCORE_MIN = 1;
export const SCORE_MAX = 10;
export const NOT_APPLICABLE_VALUE = "na";

export const CATEGORIES: Record<Category, { label: string; color: string; dot: string }> = {
  base: { label: "Tea & Base", color: "#2f855a", dot: "bg-[#2f855a]" },
  body: { label: "Body & Balance", color: "#b45309", dot: "bg-[#b45309]" },
  toppings: { label: "Boba & Toppings", color: "#9d174d", dot: "bg-[#9d174d]" },
  overall: { label: "Value & Overall", color: "#3b5bdb", dot: "bg-[#3b5bdb]" },
};

export const CATEGORY_ORDER: Category[] = ["base", "body", "toppings", "overall"];

export const METRICS: Metric[] = [
  {
    key: "baseFlavor",
    label: "Tea / Base Flavor",
    category: "base",
    blurb: "Fragrant real tea, fresh fruit, or rich roasted base — not powdery or artificial",
  },
  {
    key: "sweetnessBalance",
    label: "Sweetness Balance",
    category: "base",
    blurb: "Hits your sweetness level cleanly without tasting syrupy or cloying",
  },
  {
    key: "mouthfeel",
    label: "Creaminess / Mouthfeel",
    category: "body",
    blurb: "Silky, velvety body (or crisp & refreshing for fruit/pure tea) — never chalky or watery",
  },
  {
    key: "flavorHarmony",
    label: "Flavor Harmony",
    category: "body",
    blurb: "Tea, milk, fruit, and syrups elevate each other instead of one drowning out the rest",
  },
  {
    key: "bobaTexture",
    label: "Boba Texture (QQ)",
    category: "toppings",
    blurb: "Bouncy, tender chew all the way through — no hard core, never mushy",
    optional: true,
  },
  {
    key: "bobaFlavor",
    label: "Boba Flavor",
    category: "toppings",
    blurb: "Warm honey or caramelized brown sugar flavor soaked into every pearl",
    optional: true,
  },
  {
    key: "toppingQuality",
    label: "Topping Ratio & Quality",
    category: "toppings",
    blurb: "Generous scoop-to-sip ratio; pearls, jelly, pudding, or foam hold up to the finish",
    optional: true,
  },
  {
    key: "valueForPrice",
    label: "Value for Price",
    category: "overall",
    blurb: "Worth what you paid for the cup size, ingredients, and toppings",
  },
  {
    key: "overall",
    label: "Overall Rating",
    category: "overall",
    blurb: "The cup, all together",
  },
];

export const METRIC_KEYS: string[] = METRICS.map((m) => m.key);

export function scores(): number[] {
  const out: number[] = [];
  for (let n = SCORE_MIN; n <= SCORE_MAX; n++) out.push(n);
  return out;
}

export function metricsByCategory(category: Category): Metric[] {
  return METRICS.filter((m) => m.category === category);
}

export function metricLabel(key: string): string {
  return METRICS.find((m) => m.key === key)?.label ?? key;
}

export function categoryLabel(category: Category): string {
  return CATEGORIES[category].label;
}
