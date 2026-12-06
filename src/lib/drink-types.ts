/**
 * Canonical boba drink styles, badges, and default milk applicability.
 */

export type DrinkTypeKey =
  | "milk-tea"
  | "brown-sugar"
  | "fruit-tea"
  | "matcha-taro"
  | "cheese-foam"
  | "pure-tea"
  | "specialty";

export interface DrinkTypeMeta {
  key: DrinkTypeKey;
  label: string;
  shortLabel: string;
  description: string;
  defaultMilkApplicable: boolean;
  badgeClass: string;
}

export const DRINK_TYPE_ORDER: readonly DrinkTypeKey[] = [
  "milk-tea",
  "brown-sugar",
  "matcha-taro",
  "cheese-foam",
  "fruit-tea",
  "pure-tea",
  "specialty",
] as const;

export const DRINK_TYPES: Record<DrinkTypeKey, DrinkTypeMeta> = {
  "milk-tea": {
    key: "milk-tea",
    label: "Classic Milk Tea",
    shortLabel: "Milk Tea",
    description: "Black, jasmine, oolong, roasted, Thai, or Hong Kong milk tea",
    defaultMilkApplicable: true,
    badgeClass: "border-amber-200 bg-amber-50 text-amber-950",
  },
  "brown-sugar": {
    key: "brown-sugar",
    label: "Brown Sugar / Tiger Milk",
    shortLabel: "Brown Sugar",
    description: "Caramelized brown sugar syrup and pearls with fresh milk or milk tea",
    defaultMilkApplicable: true,
    badgeClass: "border-orange-200 bg-orange-50 text-orange-950",
  },
  "matcha-taro": {
    key: "matcha-taro",
    label: "Matcha, Hojicha & Taro",
    shortLabel: "Matcha / Taro",
    description: "Whisked matcha, roasted hojicha, ube, or fresh taro milk lattes",
    defaultMilkApplicable: true,
    badgeClass: "border-emerald-200 bg-emerald-50 text-emerald-950",
  },
  "cheese-foam": {
    key: "cheese-foam",
    label: "Cheese Foam / Cream Top",
    shortLabel: "Cheese Foam",
    description: "Brewed tea or fruit tea crowned with salted cheese or cream foam",
    defaultMilkApplicable: false,
    badgeClass: "border-yellow-200 bg-yellow-50 text-yellow-950",
  },
  "fruit-tea": {
    key: "fruit-tea",
    label: "Fruit Tea",
    shortLabel: "Fruit Tea",
    description: "Fresh fruit infusions, slushies, and citrus or mango teas",
    defaultMilkApplicable: false,
    badgeClass: "border-rose-200 bg-rose-50 text-rose-950",
  },
  "pure-tea": {
    key: "pure-tea",
    label: "Pure / Brewed Tea",
    shortLabel: "Pure Tea",
    description: "Single-origin or house-brewed oolong, green, or black tea without milk",
    defaultMilkApplicable: false,
    badgeClass: "border-lime-200 bg-lime-50 text-lime-950",
  },
  specialty: {
    key: "specialty",
    label: "Specialty / Seasonal",
    shortLabel: "Specialty",
    description: "Signature house creations, floral blends, or seasonal drinks",
    defaultMilkApplicable: true,
    badgeClass: "border-purple-200 bg-purple-50 text-purple-950",
  },
};

export function isValidDrinkType(value: string | null | undefined): value is DrinkTypeKey {
  if (!value) return false;
  return value in DRINK_TYPES;
}

export function getDrinkTypeMeta(value: string | null | undefined): DrinkTypeMeta {
  return isValidDrinkType(value) ? DRINK_TYPES[value] : DRINK_TYPES["milk-tea"];
}

export function defaultMilkApplicableForType(drinkType: DrinkTypeKey): boolean {
  return DRINK_TYPES[drinkType].defaultMilkApplicable;
}

/** Infers a canonical `DrinkTypeKey` from a drink name and optional description. */
export function inferDrinkType(name: string, description?: string | null): DrinkTypeKey {
  const text = `${name} ${description ?? ""}`;
  if (/\b(brown\s*sugar|tiger\s*milk|boba\s*milk)\b/i.test(name)) return "brown-sugar";
  if (/\b(cheese\s*foam|cheese\s*cloud|creme\s*brulee|cream\s*top|cheeso|cloud\s*tea)\b/i.test(name)) {
    return "cheese-foam";
  }
  if (/\b(matcha|hojicha|taro|ube|black\s*sesame)\b/i.test(name)) return "matcha-taro";
  if (
    /\b(fruit\s*tea|mango|strawberry|grapefruit|passion\s*fruit|lychee|peach|pineapple|lemon|yakult|grape|pomelo)\b/i
      .test(name) &&
    !/\bmilk\s*tea\b/i.test(name)
  ) {
    return "fruit-tea";
  }
  if (/\b(milk\s*tea|latte|hong\s*kong|thai\s*tea|assam\s*milk|oolong\s*milk)\b/i.test(name)) {
    return "milk-tea";
  }
  if (/\b(pure\s*tea|brewed\s*tea|four\s*seasons|dong\s*ding|alishan|jasmine\s*green\s*tea|oolong\s*tea)\b/i.test(name)) {
    return "pure-tea";
  }
  if (/\b(milk\s*tea|latte)\b/i.test(text)) return "milk-tea";
  return "specialty";
}
