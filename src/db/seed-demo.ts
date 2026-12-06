import { buildConfigKey, type MilkTypeKey, type SweetnessPct } from "../lib/drink-config.ts";
import { METRICS } from "../lib/metrics.ts";
import type { SqlStatement } from "./catalog.ts";
import { RECOMPUTE_ALL_SNAPSHOTS_SQL } from "./snapshots.ts";

/**
 * Removable demo drinkers and multi-build boba reviews so local charts and
 * build segregation have rich data immediately.
 *
 * Every demo account uses the `demo-` ID prefix so `npm run db:clear-demo`
 * removes them cleanly without touching real user reviews.
 */

const DEMO_USERS = [
  { id: "demo-maya", name: "Maya L.", email: "maya@demo.ballinboba.local" },
  { id: "demo-devon", name: "Devon K.", email: "devon@demo.ballinboba.local" },
  { id: "demo-chloe", name: "Chloe W.", email: "chloe@demo.ballinboba.local" },
  { id: "demo-kenji", name: "Kenji T.", email: "kenji@demo.ballinboba.local" },
  { id: "demo-priya", name: "Priya N.", email: "priya@demo.ballinboba.local" },
  { id: "demo-sam", name: "Sam R.", email: "sam@demo.ballinboba.local" },
] as const;

interface DemoReview {
  userId: string;
  shopSlug: string;
  drinkSlug: string;
  visitedAt: string;
  sweetnessPct: SweetnessPct;
  milkType: MilkTypeKey;
  toppings: string[];
  iceLevel: string;
  drinkSize: string;
  priceCents: number;
  review: string;
  scores: Record<string, number | null>;
}

const DEMO_REVIEWS: DemoReview[] = [
  // Boba Guys — Jasmine Milk Tea: 3 distinct segregated builds!
  {
    userId: "demo-maya",
    shopSlug: "boba-guys",
    drinkSlug: "jasmine-milk-tea",
    visitedAt: "2026-10-12",
    sweetnessPct: 25,
    milkType: "whole",
    toppings: ["boba", "pudding"],
    iceLevel: "less-ice",
    drinkSize: "regular",
    priceCents: 725,
    review: "25% sweet lets the jasmine aroma really shine, and Straus whole milk + egg pudding makes it silky without drowning out the tea.",
    scores: {
      baseFlavor: 9,
      sweetnessBalance: 9,
      mouthfeel: 9,
      flavorHarmony: 9,
      bobaTexture: 8,
      bobaFlavor: 8,
      toppingQuality: 9,
      valueForPrice: 7,
      overall: 9,
    },
  },
  {
    userId: "demo-devon",
    shopSlug: "boba-guys",
    drinkSlug: "jasmine-milk-tea",
    visitedAt: "2026-11-02",
    sweetnessPct: 25,
    milkType: "whole",
    toppings: ["boba", "pudding"],
    iceLevel: "less-ice",
    drinkSize: "large",
    priceCents: 825,
    review: "Consistent floral tea punch. Boba was super bouncy today and the pudding ratio held up to the last sip.",
    scores: {
      baseFlavor: 8,
      sweetnessBalance: 9,
      mouthfeel: 8,
      flavorHarmony: 9,
      bobaTexture: 9,
      bobaFlavor: 8,
      toppingQuality: 8,
      valueForPrice: 7,
      overall: 8,
    },
  },
  {
    userId: "demo-chloe",
    shopSlug: "boba-guys",
    drinkSlug: "jasmine-milk-tea",
    visitedAt: "2026-11-18",
    sweetnessPct: 25,
    milkType: "whole",
    toppings: ["boba", "grass-jelly"],
    iceLevel: "less-ice",
    drinkSize: "regular",
    priceCents: 725,
    review: "Swapping pudding for grass jelly gives a much lighter, herbal finish with the exact same 25% jasmine base.",
    scores: {
      baseFlavor: 9,
      sweetnessBalance: 8,
      mouthfeel: 8,
      flavorHarmony: 8,
      bobaTexture: 8,
      bobaFlavor: 7,
      toppingQuality: 9,
      valueForPrice: 7,
      overall: 8,
    },
  },
  {
    userId: "demo-priya",
    shopSlug: "boba-guys",
    drinkSlug: "jasmine-milk-tea",
    visitedAt: "2026-11-20",
    sweetnessPct: 25,
    milkType: "oat",
    toppings: ["boba", "pudding"],
    iceLevel: "less-ice",
    drinkSize: "regular",
    priceCents: 775,
    review: "Oat milk adds a subtle cereal sweetness even at 25%. Creamier than expected, slightly muting the floral jasmine notes compared to whole milk.",
    scores: {
      baseFlavor: 8,
      sweetnessBalance: 7,
      mouthfeel: 8,
      flavorHarmony: 7,
      bobaTexture: 8,
      bobaFlavor: 8,
      toppingQuality: 8,
      valueForPrice: 6,
      overall: 8,
    },
  },
  // Molly Tea — Premium Jasmine Milk Tea
  {
    userId: "demo-maya",
    shopSlug: "molly-tea",
    drinkSlug: "premium-jasmine-milk-tea",
    visitedAt: "2026-11-14",
    sweetnessPct: 30,
    milkType: "whole",
    toppings: [],
    iceLevel: "less-ice",
    drinkSize: "regular",
    priceCents: 650,
    review: "Unbelievable fresh-brewed jasmine fragrance. Best ordered without toppings so nothing competes with the tea.",
    scores: {
      baseFlavor: 10,
      sweetnessBalance: 9,
      mouthfeel: 9,
      flavorHarmony: 10,
      bobaTexture: null,
      bobaFlavor: null,
      toppingQuality: null,
      valueForPrice: 9,
      overall: 10,
    },
  },
  {
    userId: "demo-kenji",
    shopSlug: "molly-tea",
    drinkSlug: "premium-jasmine-milk-tea",
    visitedAt: "2026-11-22",
    sweetnessPct: 30,
    milkType: "whole",
    toppings: [],
    iceLevel: "regular-ice",
    drinkSize: "regular",
    priceCents: 650,
    review: "Silky light milk tea style that tastes like actual freshly steeped petals.",
    scores: {
      baseFlavor: 9,
      sweetnessBalance: 9,
      mouthfeel: 9,
      flavorHarmony: 9,
      bobaTexture: null,
      bobaFlavor: null,
      toppingQuality: null,
      valueForPrice: 8,
      overall: 9,
    },
  },
  // Asha Tea House — Hong Kong Milk Tea
  {
    userId: "demo-kenji",
    shopSlug: "asha-tea-house",
    drinkSlug: "hong-kong-milk-tea",
    visitedAt: "2026-10-25",
    sweetnessPct: 50,
    milkType: "whole",
    toppings: ["boba"],
    iceLevel: "less-ice",
    drinkSize: "regular",
    priceCents: 675,
    review: "Strong, punchy black tea tannins balanced cleanly at 50%. Honey boba has great bounce.",
    scores: {
      baseFlavor: 9,
      sweetnessBalance: 9,
      mouthfeel: 9,
      flavorHarmony: 9,
      bobaTexture: 8,
      bobaFlavor: 9,
      toppingQuality: 8,
      valueForPrice: 8,
      overall: 9,
    },
  },
  {
    userId: "demo-sam",
    shopSlug: "asha-tea-house",
    drinkSlug: "hong-kong-milk-tea",
    visitedAt: "2026-11-19",
    sweetnessPct: 50,
    milkType: "whole",
    toppings: ["boba"],
    iceLevel: "less-ice",
    drinkSize: "regular",
    priceCents: 695,
    review: "Still the benchmark for strong black tea in FiDi. Pearls were slightly firmer than usual but flavorful.",
    scores: {
      baseFlavor: 9,
      sweetnessBalance: 8,
      mouthfeel: 8,
      flavorHarmony: 9,
      bobaTexture: 7,
      bobaFlavor: 8,
      toppingQuality: 8,
      valueForPrice: 7,
      overall: 8,
    },
  },
  // Sunright Tea Studio — Sunright Boba Milk Tea
  {
    userId: "demo-chloe",
    shopSlug: "sunright-tea-studio",
    drinkSlug: "sunright-boba-milk-tea",
    visitedAt: "2026-11-05",
    sweetnessPct: 50,
    milkType: "non-dairy",
    toppings: ["boba"],
    iceLevel: "less-ice",
    drinkSize: "large",
    priceCents: 675,
    review: "Classic nostalgic Taiwanese milk tea creamer mouthfeel with super warm, soft-chewy honey boba.",
    scores: {
      baseFlavor: 8,
      sweetnessBalance: 8,
      mouthfeel: 9,
      flavorHarmony: 9,
      bobaTexture: 9,
      bobaFlavor: 9,
      toppingQuality: 9,
      valueForPrice: 9,
      overall: 9,
    },
  },
  // Yi Fang — Yi Fang Fruit Tea (non-milk drink)
  {
    userId: "demo-devon",
    shopSlug: "yi-fang",
    drinkSlug: "yi-fang-fruit-tea",
    visitedAt: "2026-11-09",
    sweetnessPct: 30,
    milkType: "none",
    toppings: ["aiyu-jelly"],
    iceLevel: "less-ice",
    drinkSize: "large",
    priceCents: 750,
    review: "Bright pineapple and passionfruit tang without artificial syrupiness. Adding aiyu jelly makes it ridiculously refreshing.",
    scores: {
      baseFlavor: 9,
      sweetnessBalance: 9,
      mouthfeel: 8,
      flavorHarmony: 9,
      bobaTexture: null,
      bobaFlavor: null,
      toppingQuality: 9,
      valueForPrice: 8,
      overall: 9,
    },
  },
  // Tiger Sugar — Brown Sugar Boba Milk
  {
    userId: "demo-sam",
    shopSlug: "tiger-sugar",
    drinkSlug: "brown-sugar-boba-milk",
    visitedAt: "2026-11-11",
    sweetnessPct: 100,
    milkType: "whole",
    toppings: ["brown-sugar-boba"],
    iceLevel: "regular-ice",
    drinkSize: "regular",
    priceCents: 695,
    review: "Pure dessert in a cup. Deep roasted molasses notes on the pearls, rich cream mousse on top.",
    scores: {
      baseFlavor: 8,
      sweetnessBalance: 7,
      mouthfeel: 9,
      flavorHarmony: 8,
      bobaTexture: 9,
      bobaFlavor: 10,
      toppingQuality: 9,
      valueForPrice: 8,
      overall: 8,
    },
  },
  // TP Tea — Pearl Tie Guan Yin Tea Latte
  {
    userId: "demo-priya",
    shopSlug: "tp-tea",
    drinkSlug: "tie-guan-yin-tea-latte",
    visitedAt: "2026-11-15",
    sweetnessPct: 30,
    milkType: "whole",
    toppings: ["boba"],
    iceLevel: "less-ice",
    drinkSize: "regular",
    priceCents: 695,
    review: "Toasty roasted Tie Guan Yin really punches through the milk. Small bouncy pearls are top tier.",
    scores: {
      baseFlavor: 9,
      sweetnessBalance: 9,
      mouthfeel: 8,
      flavorHarmony: 9,
      bobaTexture: 9,
      bobaFlavor: 8,
      toppingQuality: 8,
      valueForPrice: 8,
      overall: 9,
    },
  },
];

export function buildSeedDemoStatements(): {
  statements: SqlStatement[];
  users: number;
  reviews: number;
} {
  const now = new Date().toISOString();
  const statements: SqlStatement[] = [];

  for (const user of DEMO_USERS) {
    statements.push({
      sql: `
        INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt)
        VALUES (?, ?, ?, 1, ?, ?)
        ON CONFLICT(id) DO UPDATE SET name = excluded.name, updatedAt = excluded.updatedAt
      `,
      params: [user.id, user.name, user.email, now, now],
    });
  }

  const metricCols = METRICS.map((m) => m.key).join(", ");
  const metricPlaceholders = METRICS.map(() => "?").join(", ");

  for (const item of DEMO_REVIEWS) {
    const sortedToppings = [...item.toppings].sort((a, b) => a.localeCompare(b));
    const configKey = buildConfigKey(item.sweetnessPct, item.milkType, sortedToppings);
    const toppingsJson = JSON.stringify(sortedToppings);

    statements.push({
      sql: `
        INSERT OR REPLACE INTO DrinkReviews (
          drinkId, shopId, userId, visitedAt,
          configKey, sweetnessPct, milkType, toppingsJson,
          iceLevel, drinkSize, review,
          ${metricCols}
        )
        SELECT d.id, s.id, ?, ?, ?, ?, ?, ?, ?, ?, ?, ${metricPlaceholders}
        FROM Drinks d
        JOIN Shops s ON s.id = d.shopId
        WHERE s.slug = ? AND d.slug = ?
      `,
      params: [
        item.userId,
        item.visitedAt,
        configKey,
        item.sweetnessPct,
        item.milkType,
        toppingsJson,
        item.iceLevel,
        item.drinkSize,
        item.review,
        ...METRICS.map((m) => item.scores[m.key] ?? null),
        item.shopSlug,
        item.drinkSlug,
      ],
    });

    statements.push({
      sql: `
        INSERT OR REPLACE INTO DrinkPriceHistory (
          drinkId, reviewId, userId, observedAt, priceCents, drinkSize
        )
        SELECT r.drinkId, r.id, r.userId, r.visitedAt, ?, r.drinkSize
        FROM DrinkReviews r
        JOIN Drinks d ON d.id = r.drinkId
        JOIN Shops s ON s.id = d.shopId
        WHERE s.slug = ? AND d.slug = ? AND r.userId = ? AND r.configKey = ? AND r.visitedAt = ?
      `,
      params: [
        item.priceCents,
        item.shopSlug,
        item.drinkSlug,
        item.userId,
        configKey,
        item.visitedAt,
      ],
    });
  }

  for (const sql of RECOMPUTE_ALL_SNAPSHOTS_SQL) {
    statements.push({ sql, params: [] });
  }

  return { statements, users: DEMO_USERS.length, reviews: DEMO_REVIEWS.length };
}

export function buildClearDemoStatements(): SqlStatement[] {
  const statements: SqlStatement[] = [
    { sql: `DELETE FROM DrinkPriceHistory WHERE userId LIKE 'demo-%'`, params: [] },
    { sql: `DELETE FROM ReviewPhotos WHERE userId LIKE 'demo-%'`, params: [] },
    { sql: `DELETE FROM DrinkReviews WHERE userId LIKE 'demo-%'`, params: [] },
    { sql: `DELETE FROM session WHERE userId LIKE 'demo-%'`, params: [] },
    { sql: `DELETE FROM account WHERE userId LIKE 'demo-%'`, params: [] },
    { sql: `DELETE FROM user WHERE id LIKE 'demo-%'`, params: [] },
  ];

  for (const sql of RECOMPUTE_ALL_SNAPSHOTS_SQL) {
    statements.push({ sql, params: [] });
  }

  return statements;
}
