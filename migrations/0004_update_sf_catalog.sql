-- San Francisco catalog updates:
-- 1. Replace "Roasted Oolong Milk Tea" with "Black Sesame Matcha Latte" at Asha Tea House.
-- 2. Remove Molly Tea, Sunright Tea Studio, Tiger Sugar, and TP Tea (and dependent rows).
-- 3. Rename Heytea's "Succulent Grape Boom" -> "Crisp Grape Boom" and
--    "Roasted Brown Bobo Milk" -> "Supreme Brown Sugar Bobo Milk Tea".

-- 1. Asha Tea House: Roasted Oolong Milk Tea -> Black Sesame Matcha Latte
UPDATE Drinks
SET
  name = 'Black Sesame Matcha Latte',
  slug = 'black-sesame-matcha-latte',
  description = 'Nutty roasted black sesame layered with milk and freshly whisked matcha.',
  drinkType = 'matcha-taro',
  milkApplicable = 1,
  updatedAt = datetime('now')
WHERE slug = 'roasted-oolong-milk-tea'
  AND shopId = (SELECT id FROM Shops WHERE slug = 'asha-tea-house')
  AND NOT EXISTS (
    SELECT 1 FROM Drinks d2
    WHERE d2.shopId = Drinks.shopId AND d2.slug = 'black-sesame-matcha-latte'
  )
  AND NOT EXISTS (
    SELECT 1 FROM DrinkReviews r WHERE r.drinkId = Drinks.id
  )
  AND NOT EXISTS (
    SELECT 1 FROM DrinkPriceHistory p WHERE p.drinkId = Drinks.id
  )
  AND NOT EXISTS (
    SELECT 1 FROM DrinkReviewsAggregateSnapshots s WHERE s.drinkId = Drinks.id
  );

DELETE FROM Drinks
WHERE slug = 'roasted-oolong-milk-tea'
  AND shopId = (SELECT id FROM Shops WHERE slug = 'asha-tea-house')
  AND NOT EXISTS (
    SELECT 1 FROM DrinkReviews r WHERE r.drinkId = Drinks.id
  )
  AND NOT EXISTS (
    SELECT 1 FROM DrinkPriceHistory p WHERE p.drinkId = Drinks.id
  )
  AND NOT EXISTS (
    SELECT 1 FROM DrinkReviewsAggregateSnapshots s WHERE s.drinkId = Drinks.id
  );

-- 2. Remove Molly Tea, Sunright Tea Studio, Tiger Sugar, and TP Tea
DELETE FROM ReviewPhotos
WHERE reviewId IN (
  SELECT r.id
  FROM DrinkReviews r
  JOIN Shops s ON s.id = r.shopId
  WHERE s.slug IN ('molly-tea', 'sunright-tea-studio', 'tiger-sugar', 'tp-tea')
);

DELETE FROM DrinkPriceHistory
WHERE drinkId IN (
  SELECT d.id
  FROM Drinks d
  JOIN Shops s ON s.id = d.shopId
  WHERE s.slug IN ('molly-tea', 'sunright-tea-studio', 'tiger-sugar', 'tp-tea')
);

DELETE FROM DrinkReviewsAggregateSnapshots
WHERE drinkId IN (
  SELECT d.id
  FROM Drinks d
  JOIN Shops s ON s.id = d.shopId
  WHERE s.slug IN ('molly-tea', 'sunright-tea-studio', 'tiger-sugar', 'tp-tea')
);

DELETE FROM DrinkReviews
WHERE shopId IN (
  SELECT id FROM Shops
  WHERE slug IN ('molly-tea', 'sunright-tea-studio', 'tiger-sugar', 'tp-tea')
);

DELETE FROM Drinks
WHERE shopId IN (
  SELECT id FROM Shops
  WHERE slug IN ('molly-tea', 'sunright-tea-studio', 'tiger-sugar', 'tp-tea')
);

DELETE FROM Shops
WHERE slug IN ('molly-tea', 'sunright-tea-studio', 'tiger-sugar', 'tp-tea');

-- 3. Heytea: Succulent Grape Boom -> Crisp Grape Boom
UPDATE Drinks
SET
  name = 'Crisp Grape Boom',
  slug = 'crisp-grape-boom',
  updatedAt = datetime('now')
WHERE slug = 'succulent-grape-boom'
  AND shopId = (SELECT id FROM Shops WHERE slug = 'heytea')
  AND NOT EXISTS (
    SELECT 1 FROM Drinks d2
    WHERE d2.shopId = Drinks.shopId AND d2.slug = 'crisp-grape-boom'
  );

DELETE FROM Drinks
WHERE slug = 'succulent-grape-boom'
  AND shopId = (SELECT id FROM Shops WHERE slug = 'heytea')
  AND NOT EXISTS (
    SELECT 1 FROM DrinkReviews r WHERE r.drinkId = Drinks.id
  )
  AND NOT EXISTS (
    SELECT 1 FROM DrinkPriceHistory p WHERE p.drinkId = Drinks.id
  )
  AND NOT EXISTS (
    SELECT 1 FROM DrinkReviewsAggregateSnapshots s WHERE s.drinkId = Drinks.id
  );

-- 4. Heytea: Roasted Brown Bobo Milk -> Supreme Brown Sugar Bobo Milk Tea
UPDATE Drinks
SET
  name = 'Supreme Brown Sugar Bobo Milk Tea',
  slug = 'supreme-brown-sugar-bobo-milk-tea',
  description = 'Smoky brown sugar pearls layered with rich milk tea and salted cheese cloud.',
  updatedAt = datetime('now')
WHERE slug = 'roasted-brown-bobo-milk'
  AND shopId = (SELECT id FROM Shops WHERE slug = 'heytea')
  AND NOT EXISTS (
    SELECT 1 FROM Drinks d2
    WHERE d2.shopId = Drinks.shopId AND d2.slug = 'supreme-brown-sugar-bobo-milk-tea'
  );

DELETE FROM Drinks
WHERE slug = 'roasted-brown-bobo-milk'
  AND shopId = (SELECT id FROM Shops WHERE slug = 'heytea')
  AND NOT EXISTS (
    SELECT 1 FROM DrinkReviews r WHERE r.drinkId = Drinks.id
  )
  AND NOT EXISTS (
    SELECT 1 FROM DrinkPriceHistory p WHERE p.drinkId = Drinks.id
  )
  AND NOT EXISTS (
    SELECT 1 FROM DrinkReviewsAggregateSnapshots s WHERE s.drinkId = Drinks.id
  );
