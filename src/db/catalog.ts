import {
  defaultMilkApplicableForType,
  type DrinkTypeKey,
  inferDrinkType,
} from "../lib/drink-types.ts";

/**
 * Curated starter catalog of San Francisco boba shops and signature drinks.
 *
 * Edit this list and run `npm run db:sync-catalog` (local) or
 * `npm run db:sync-catalog:remote` (production). Matches on slug, updates in
 * place, and never deletes existing reviews.
 */

export interface CatalogCity {
  name: string;
  slug: string;
  region?: string | null;
  country?: string | null;
}

export interface CatalogDrink {
  name: string;
  slug: string;
  description?: string;
  drinkType?: DrinkTypeKey;
  milkApplicable?: boolean;
}

export interface CatalogShop {
  name: string;
  slug: string;
  city: CatalogCity;
  address?: string;
  neighborhood?: string;
  latitude?: number;
  longitude?: number;
  drinks: CatalogDrink[];
}

export interface SqlStatement {
  sql: string;
  params: (string | number | null)[];
}

export const SAN_FRANCISCO_CITY: CatalogCity = {
  name: "San Francisco",
  slug: "san-francisco",
  region: "CA",
  country: "US",
};

/** Slugs reserved by app routes; shops cannot claim these. */
export const RESERVED_SLUGS = new Set([
  "about",
  "account",
  "add-shop-form.js",
  "admin",
  "all",
  "api",
  "assets",
  "cities",
  "contact",
  "contact-us",
  "dmca",
  "favicon.svg",
  "photos",
  "photos.css",
  "privacy",
  "privacy-policy",
  "public",
  "ratings.css",
  "reviews",
  "score-explorer.css",
  "score-explorer.js",
  "shops",
  "sign-in",
  "sign-out",
  "terms",
  "terms-of-use",
  "theme.css",
]);

export const CATALOG: CatalogShop[] = [
  {
    name: "Boba Guys",
    slug: "boba-guys",
    city: SAN_FRANCISCO_CITY,
    address: "3491 19th St, San Francisco, CA 94110",
    neighborhood: "Mission",
    latitude: 37.7600,
    longitude: -122.4212,
    drinks: [
      {
        name: "Classic Milk Tea",
        slug: "classic-milk-tea",
        description: "Organic black tea brewed strong with Straus milk or alt milk.",
        drinkType: "milk-tea",
      },
      {
        name: "Jasmine Milk Tea",
        slug: "jasmine-milk-tea",
        description: "Fragrant jasmine green tea paired with creamy milk.",
        drinkType: "milk-tea",
      },
      {
        name: "Strawberry Matcha Latte",
        slug: "strawberry-matcha-latte",
        description: "House-made strawberry puree layered with milk and ceremonial matcha.",
        drinkType: "matcha-taro",
      },
    ],
  },
  {
    name: "Asha Tea House",
    slug: "asha-tea-house",
    city: SAN_FRANCISCO_CITY,
    address: "17 Kearny St, San Francisco, CA 94108",
    neighborhood: "Financial District",
    latitude: 37.7882,
    longitude: -122.4036,
    drinks: [
      {
        name: "Hong Kong Milk Tea",
        slug: "hong-kong-milk-tea",
        description: "Bold Assam & Ceylon blend pulled smooth with creamy dairy.",
        drinkType: "milk-tea",
      },
      {
        name: "Black Sesame Matcha Latte",
        slug: "black-sesame-matcha-latte",
        description: "Nutty roasted black sesame layered with milk and freshly whisked matcha.",
        drinkType: "matcha-taro",
      },
      {
        name: "Matcha Latte",
        slug: "matcha-latte",
        description: "Freshly hand-whisked Uji matcha over cold or hot milk.",
        drinkType: "matcha-taro",
      },
    ],
  },
  {
    name: "Urban Ritual",
    slug: "urban-ritual",
    city: SAN_FRANCISCO_CITY,
    address: "488 Fell St, San Francisco, CA 94102",
    neighborhood: "Hayes Valley",
    latitude: 37.7757,
    longitude: -122.4259,
    drinks: [
      {
        name: "Creme Brulee Milk Tea",
        slug: "creme-brulee-milk-tea",
        description: "House milk tea topped with torched custard cream foam.",
        drinkType: "specialty",
      },
      {
        name: "Matcha Toffee",
        slug: "matcha-toffee",
        description: "Ceremonial matcha latte crowned with crunchy house-made toffee.",
        drinkType: "matcha-taro",
      },
      {
        name: "Jasmine Milk Tea",
        slug: "jasmine-milk-tea",
        description: "Floral jasmine green tea with silky milk.",
        drinkType: "milk-tea",
      },
    ],
  },
  {
    name: "Yi Fang Taiwan Fruit Tea",
    slug: "yi-fang",
    city: SAN_FRANCISCO_CITY,
    address: "2340 Irving St, San Francisco, CA 94122",
    neighborhood: "Inner Sunset",
    latitude: 37.7634,
    longitude: -122.4828,
    drinks: [
      {
        name: "Yi Fang Fruit Tea",
        slug: "yi-fang-fruit-tea",
        description: "Signature mountain tea steeped with pineapple jam, passionfruit, and sliced fruit.",
        drinkType: "fruit-tea",
        milkApplicable: false,
      },
      {
        name: "Brown Sugar Pearl Tea Latte",
        slug: "brown-sugar-pearl-tea-latte",
        description: "Warm caramelized brown sugar pearls swirled with fresh milk and black tea.",
        drinkType: "brown-sugar",
      },
      {
        name: "Wintermelon Lemonade",
        slug: "wintermelon-lemonade",
        description: "Slow-simmered Taiwanese wintermelon tea balanced with fresh lemon.",
        drinkType: "fruit-tea",
        milkApplicable: false,
      },
    ],
  },
  {
    name: "Heytea",
    slug: "heytea",
    city: SAN_FRANCISCO_CITY,
    address: "718 Grant Ave, San Francisco, CA 94108",
    neighborhood: "Chinatown",
    latitude: 37.7936,
    longitude: -122.4064,
    drinks: [
      {
        name: "Supreme Brown Sugar Bobo Milk Tea",
        slug: "supreme-brown-sugar-bobo-milk-tea",
        description: "Smoky brown sugar pearls layered with rich milk tea and salted cheese cloud.",
        drinkType: "brown-sugar",
      },
      {
        name: "Crisp Grape Boom",
        slug: "crisp-grape-boom",
        description: "Hand-peeled Kyoho grape slush over jasmine tea with salted cheese foam.",
        drinkType: "fruit-tea",
        milkApplicable: false,
      },
      {
        name: "Triple Supreme Matcha Latte",
        slug: "triple-supreme-matcha-latte",
        description: "Layered ceremonial matcha, milk, and matcha cloud cream.",
        drinkType: "matcha-taro",
      },
    ],
  },
];

export function buildCatalogStatements(): {
  statements: SqlStatement[];
  shops: number;
  drinks: number;
} {
  const statements: SqlStatement[] = [];
  const seenCities = new Set<string>();
  let drinkCount = 0;

  for (const shop of CATALOG) {
    if (RESERVED_SLUGS.has(shop.slug)) {
      throw new Error(`Catalog shop slug "${shop.slug}" collides with a reserved app route.`);
    }

    if (!seenCities.has(shop.city.slug)) {
      seenCities.add(shop.city.slug);
      statements.push({
        sql: `
          INSERT INTO Cities (name, slug, region, country)
          VALUES (?, ?, ?, ?)
          ON CONFLICT(slug) DO UPDATE SET
            name = excluded.name,
            region = COALESCE(excluded.region, Cities.region),
            country = COALESCE(excluded.country, Cities.country),
            updatedAt = datetime('now')
        `,
        params: [shop.city.name, shop.city.slug, shop.city.region ?? null, shop.city.country ?? null],
      });
    }

    statements.push({
      sql: `
        INSERT INTO Shops (name, slug, cityId, address, neighborhood, latitude, longitude)
        VALUES (?, ?, (SELECT id FROM Cities WHERE slug = ?), ?, ?, ?, ?)
        ON CONFLICT(slug) DO UPDATE SET
          name = excluded.name,
          cityId = excluded.cityId,
          address = excluded.address,
          neighborhood = excluded.neighborhood,
          latitude = excluded.latitude,
          longitude = excluded.longitude,
          updatedAt = datetime('now')
      `,
      params: [
        shop.name,
        shop.slug,
        shop.city.slug,
        shop.address ?? null,
        shop.neighborhood ?? null,
        shop.latitude ?? null,
        shop.longitude ?? null,
      ],
    });

    for (const drink of shop.drinks) {
      const drinkType = drink.drinkType ?? inferDrinkType(drink.name, drink.description);
      const milkApplicable = drink.milkApplicable ?? defaultMilkApplicableForType(drinkType);
      drinkCount++;
      statements.push({
        sql: `
          INSERT INTO Drinks (name, slug, description, drinkType, milkApplicable, shopId)
          VALUES (?, ?, ?, ?, ?, (SELECT id FROM Shops WHERE slug = ?))
          ON CONFLICT(slug, shopId) DO UPDATE SET
            name = excluded.name,
            description = excluded.description,
            drinkType = excluded.drinkType,
            milkApplicable = excluded.milkApplicable,
            updatedAt = datetime('now')
        `,
        params: [
          drink.name,
          drink.slug,
          drink.description ?? null,
          drinkType,
          milkApplicable ? 1 : 0,
          shop.slug,
        ],
      });
    }
  }

  return { statements, shops: CATALOG.length, drinks: drinkCount };
}
