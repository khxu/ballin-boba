import { Hono } from "hono";
import { getViewer, signInPath, type Viewer } from "../auth/session.ts";
import { Layout } from "../components/Layout.tsx";
import {
  type CityWithStats,
  formatCityLabel,
  formatLocationLabel,
  getCityBySlug,
} from "../db/cities.ts";
import { listShops, type ShopWithStats } from "../db/queries.ts";
import { getActiveCity, getCities, setCityCookie } from "../lib/city-context.ts";
import { formatAverage, formatPriceRange, pluralize } from "../lib/format.ts";
import { CATEGORIES, CATEGORY_ORDER, metricsByCategory } from "../lib/metrics.ts";
import type { AppEnv } from "../types.ts";

export const pageRoutes = new Hono<AppEnv>();

function ShopCard(
  {
    shop,
    showCity = false,
  }: {
    shop: ShopWithStats;
    showCity?: boolean;
  },
) {
  const priceRange = formatPriceRange(shop.minPriceCents, shop.maxPriceCents);
  const locationText = showCity
    ? formatLocationLabel(shop.neighborhood, shop.cityName)
    : shop.neighborhood ?? shop.cityName;

  return (
    <li class="rounded-lg border border-neutral-200 bg-white p-4 transition hover:border-neutral-400">
      <div class="flex items-start justify-between gap-2">
        <a href={`/${shop.slug}`} class="text-lg font-semibold hover:underline">
          {shop.name}
        </a>
        {showCity && (
          <a
            href={`/cities/${shop.citySlug}`}
            class="shrink-0 rounded-full border border-neutral-200 bg-neutral-50 px-2 py-0.5 text-[11px] font-medium text-neutral-600 hover:border-neutral-400 hover:text-neutral-900"
          >
            {shop.cityName}
          </a>
        )}
      </div>
      {locationText && <p class="text-sm text-neutral-500">{locationText}</p>}
      <p class="mt-2 text-sm text-neutral-700">
        {pluralize(shop.drinkCount, "drink")}
        {priceRange ? ` · ${priceRange}` : ""} ·{" "}
        {shop.reviewCount === 0
          ? "No ratings yet"
          : `${pluralize(shop.reviewCount, "review")} · avg ${formatAverage(shop.averageOverall)}`}
      </p>
    </li>
  );
}

function CityDirectoryPage(
  {
    city,
    shops,
    cities,
    viewer,
    currentPath,
  }: {
    city: CityWithStats | null;
    shops: ShopWithStats[];
    cities: CityWithStats[];
    viewer: Viewer | null;
    currentPath: string;
  },
) {
  const cityLabel = city ? formatCityLabel(city) : "All cities";
  const addHref = city
    ? `/shops/new?city=${encodeURIComponent(city.slug)}`
    : "/shops/new";
  const otherCities = city ? cities.filter((c) => c.slug !== city.slug) : [];

  return (
    <Layout
      title={city && currentPath !== "/" ? `${city.name} Boba` : "Ballin Boba"}
      viewer={viewer}
      currentPath={currentPath}
      activeCity={city}
      cities={cities}
    >
      <section class="mb-8 rounded-2xl border border-neutral-200 bg-white p-6 shadow-sm sm:p-8">
        <p class="text-xs font-semibold uppercase tracking-wider text-neutral-500">
          {city ? `${cityLabel} Boba Guide` : "Global Boba Guide"}
        </p>
        <h1 class="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">
          {city ? `Rate boba in ${city.name}, down to the exact order.` : "Rate boba, down to the exact order."}
        </h1>
        <p class="mt-2 max-w-2xl text-neutral-700">
          Every cup is scored across <strong>9 dimensions</strong> — and segregated by{" "}
          <strong>sweetness %</strong>, <strong>milk type</strong>, and <strong>toppings</strong>,
          because 25% sweet whole milk with boba &amp; pudding is a totally different drink than
          50% oat milk with grass jelly.
        </p>
        <div class="mt-4 flex flex-wrap items-center gap-3 text-xs">
          <a
            href={viewer ? addHref : signInPath(addHref)}
            class="rounded bg-neutral-900 px-3.5 py-2 font-medium text-white hover:bg-neutral-700"
          >
            + Add a shop &amp; score a drink
          </a>
          <a
            href="/about"
            class="rounded border border-neutral-300 bg-neutral-50 px-3.5 py-2 font-medium text-neutral-800 hover:bg-neutral-100"
          >
            How the 9 dimensions work
          </a>
        </div>
      </section>

      <section>
        <div class="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div class="flex flex-wrap items-baseline gap-3">
            <h2 class="text-lg font-semibold">
              {city ? `${city.name} boba shops` : "All boba shops"}
            </h2>
            {cities.length > 1 && (
              <a href="/all" class="text-xs font-medium text-neutral-500 underline hover:text-neutral-900">
                View all cities →
              </a>
            )}
          </div>
          <a
            href={viewer ? addHref : signInPath(addHref)}
            class="rounded bg-neutral-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-neutral-700"
          >
            + Add a shop
          </a>
        </div>

        {shops.length === 0
          ? (
            <div class="rounded-lg border border-dashed border-neutral-300 bg-white p-6 text-neutral-600">
              <p>No boba shops listed in {city ? city.name : "this directory"} yet.</p>
              <p class="mt-2 text-sm">
                <a
                  href={viewer ? addHref : signInPath(addHref)}
                  class="font-medium text-neutral-900 underline"
                >
                  Be the first to add one and rate a drink
                </a>
                .
              </p>
            </div>
          )
          : (
            <ul class="grid gap-3 sm:grid-cols-2">
              {shops.map((shop) => <ShopCard key={shop.id} shop={shop} />)}
            </ul>
          )}
      </section>

      {otherCities.length > 0 && (
        <section class="mt-10 border-t border-neutral-200 pt-6">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="text-sm font-semibold text-neutral-800">Other cities</h2>
            <a href="/all" class="text-xs text-neutral-600 underline hover:text-neutral-900">
              All cities ({cities.length}) →
            </a>
          </div>
          <div class="mt-3 flex flex-wrap gap-2">
            {otherCities.map((other) => (
              <a
                key={other.slug}
                href={`/cities/${other.slug}`}
                class="inline-flex items-center gap-1.5 rounded-full border border-neutral-200 bg-white px-3 py-1 text-xs font-medium text-neutral-700 hover:border-neutral-400 hover:text-neutral-900"
              >
                <span>{formatCityLabel(other)}</span>
                <span class="text-neutral-400">{other.shopCount}</span>
              </a>
            ))}
          </div>
        </section>
      )}
    </Layout>
  );
}

pageRoutes.get("/", async (c) => {
  const activeCity = getActiveCity(c);
  const cities = getCities(c);
  const shops = await listShops(
    c.env.DB,
    activeCity ? { cityId: activeCity.id } : {},
  );

  return c.html(
    <CityDirectoryPage
      city={activeCity}
      shops={shops}
      cities={cities}
      viewer={getViewer(c)}
      currentPath="/"
    />,
  );
});

pageRoutes.get("/cities", (c) => {
  const viewer = getViewer(c);
  const cities = getCities(c);
  const activeCity = getActiveCity(c);

  return c.html(
    <Layout
      title="Cities"
      viewer={viewer}
      currentPath="/cities"
      activeCity={activeCity}
      cities={cities}
    >
      <div class="mb-6 flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h1 class="text-2xl font-bold tracking-tight">Cities</h1>
          <p class="mt-1 text-sm text-neutral-600">
            Browse boba shops by city, or add a new city when submitting a shop.
          </p>
        </div>
        <a
          href={viewer ? "/shops/new" : signInPath("/shops/new")}
          class="rounded bg-neutral-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-neutral-700"
        >
          + Add a shop or city
        </a>
      </div>

      <ul class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {cities.map((city) => (
          <li key={city.slug} class="rounded-lg border border-neutral-200 bg-white p-4">
            <a href={`/cities/${city.slug}`} class="text-lg font-semibold hover:underline">
              {formatCityLabel(city)}
            </a>
            <p class="mt-1 text-sm text-neutral-600">
              {pluralize(city.shopCount, "shop")} · {pluralize(city.drinkCount, "drink")} ·{" "}
              {pluralize(city.reviewCount, "review")}
            </p>
          </li>
        ))}
      </ul>
    </Layout>,
  );
});

pageRoutes.get("/cities/:citySlug", async (c) => {
  const slug = c.req.param("citySlug").trim().toLowerCase();
  const city = await getCityBySlug(c.env.DB, slug);
  if (!city) return c.notFound();

  setCityCookie(c, city.slug);
  const shops = await listShops(c.env.DB, { cityId: city.id });

  return c.html(
    <CityDirectoryPage
      city={city}
      shops={shops}
      cities={getCities(c)}
      viewer={getViewer(c)}
      currentPath={`/cities/${city.slug}`}
    />,
  );
});

pageRoutes.get("/all", async (c) => {
  const viewer = getViewer(c);
  const sort = c.req.query("sort") === "rating" ? "rating" : "name";
  const shops = await listShops(c.env.DB, { sort });

  return c.html(
    <Layout
      title="All cities"
      viewer={viewer}
      currentPath="/all"
      activeCity={getActiveCity(c)}
      cities={getCities(c)}
    >
      <div class="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 class="text-2xl font-bold tracking-tight">All boba shops</h1>
          <p class="mt-1 text-sm text-neutral-600">
            {pluralize(shops.length, "shop")} across {pluralize(getCities(c).length, "city", "cities")}.
          </p>
        </div>

        <div class="flex items-center gap-2 text-xs">
          <div class="inline-flex rounded-full border border-neutral-200 bg-white p-0.5">
            <a
              href="/all"
              class={`rounded-full px-3 py-1 font-medium ${
                sort === "name" ? "bg-neutral-900 text-white" : "text-neutral-600 hover:text-neutral-900"
              }`}
            >
              Most reviewed
            </a>
            <a
              href="/all?sort=rating"
              class={`rounded-full px-3 py-1 font-medium ${
                sort === "rating"
                  ? "bg-neutral-900 text-white"
                  : "text-neutral-600 hover:text-neutral-900"
              }`}
            >
              Top rated
            </a>
          </div>
          <a
            href={viewer ? "/shops/new" : signInPath("/shops/new")}
            class="rounded bg-neutral-900 px-3 py-1.5 font-medium text-white hover:bg-neutral-700"
          >
            + Add shop
          </a>
        </div>
      </div>

      <ul class="grid gap-3 sm:grid-cols-2">
        {shops.map((shop) => <ShopCard key={shop.id} shop={shop} showCity />)}
      </ul>
    </Layout>,
  );
});

pageRoutes.get("/about", (c) => {
  return c.html(
    <Layout
      title="About"
      viewer={getViewer(c)}
      currentPath="/about"
      activeCity={getActiveCity(c)}
      cities={getCities(c)}
    >
      <div class="mx-auto max-w-3xl space-y-8">
        <section>
          <h1 class="text-3xl font-bold tracking-tight">About Ballin Boba</h1>
          <p class="mt-2 text-neutral-700">
            A single 5-star rating can’t tell you whether a milk tea had fragrant real tea leaves,
            silky body, chewy honey pearls, or whether the reviewer ordered it 100% sweet with oat
            milk and egg pudding. Ballin Boba fixes both problems:
          </p>
          <ul class="mt-3 list-disc space-y-1.5 pl-5 text-sm text-neutral-700">
            <li>
              <strong>9 focused dimensions</strong> scored from 1 to 10 (with <code>N/A</code> for
              boba/topping dimensions when you order a drink without pearls or toppings).
            </li>
            <li>
              <strong>Ratings separated by drink order</strong>: every review records your exact{" "}
              <strong>sweetness %</strong>, <strong>milk type</strong> (when applicable), and{" "}
              <strong>toppings</strong>. Different drink orders get their own score profiles and review
              lists so ratings always compare the exact same drink.
            </li>
            <li>
              <strong>One vote per drinker per order</strong>: drink it ten times, log ten visits —
              aggregate charts always count each drinker’s latest visit for that order.
            </li>
          </ul>
        </section>

        <section class="space-y-4">
          <h2 class="text-xl font-semibold">The 9 rating dimensions</h2>
          {CATEGORY_ORDER.map((categoryKey) => {
            const cat = CATEGORIES[categoryKey];
            const catMetrics = metricsByCategory(categoryKey);
            return (
              <div key={categoryKey} class="rounded-lg border border-neutral-200 bg-white p-4">
                <h3 class="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-neutral-700">
                  <span
                    class="inline-block h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: cat.color }}
                  />
                  {cat.label}
                </h3>
                <dl class="mt-3 space-y-2.5 text-sm">
                  {catMetrics.map((m) => (
                    <div key={m.key}>
                      <dt class="font-semibold text-neutral-900">
                        {m.label}
                        {m.optional && (
                          <span class="ml-1.5 rounded bg-neutral-100 px-1.5 py-0.5 text-[11px] font-normal text-neutral-600">
                            optional / N/A
                          </span>
                        )}
                      </dt>
                      <dd class="text-neutral-600">{m.blurb}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            );
          })}
        </section>
      </div>
    </Layout>,
  );
});
