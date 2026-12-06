import type { DrinkBuildSummary } from "../db/queries.ts";
import {
  formatSweetness,
  formatToppingsList,
  milkTypeLabel,
} from "../lib/drink-config.ts";
import { formatAverage, pluralize, scoreChipClass } from "../lib/format.ts";

/**
 * Segregated Drink Build switcher shown on every drink page.
 *
 * Each unique `(sweetness %, milk type, toppings)` build has its own Score
 * Explorer snapshot and review list — never blended across different orders.
 */
export function BuildSelector(
  {
    builds,
    activeBuild,
    basePath,
    compareScope,
    reviewThisHref,
    reviewOtherHref,
  }: {
    builds: DrinkBuildSummary[];
    activeBuild: DrinkBuildSummary | null;
    basePath: string;
    compareScope: "city" | "all";
    reviewThisHref: string;
    reviewOtherHref: string;
  },
) {
  if (builds.length === 0) return null;

  const buildHref = (configKey: string) => {
    const params = new URLSearchParams();
    params.set("config", configKey);
    if (compareScope === "all") params.set("compare", "all");
    return `${basePath}?${params.toString()}`;
  };

  return (
    <section
      aria-labelledby="builds-heading"
      class="rounded-xl border border-neutral-200 bg-white p-4 sm:p-5"
    >
      <div class="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 id="builds-heading" class="text-base font-semibold text-neutral-900">
            Reviewed order builds ({builds.length})
          </h2>
          <p class="mt-0.5 text-xs text-neutral-500">
            Scores and reviews are strictly separated by sweetness %, milk type, and toppings.
          </p>
        </div>
        <div class="flex flex-wrap items-center gap-2 text-xs">
          <a
            href={reviewThisHref}
            class="rounded bg-neutral-900 px-3 py-1.5 font-medium text-white hover:bg-neutral-700"
          >
            Review this build
          </a>
          <a
            href={reviewOtherHref}
            class="rounded border border-neutral-300 bg-white px-3 py-1.5 font-medium text-neutral-800 hover:bg-neutral-50"
          >
            + Rate another build
          </a>
        </div>
      </div>

      <ul class="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {builds.map((build) => {
          const isActive = activeBuild?.configKey === build.configKey;
          return (
            <li key={build.configKey}>
              <a
                href={buildHref(build.configKey)}
                aria-current={isActive ? "true" : undefined}
                class={`flex h-full flex-col justify-between rounded-lg border p-3 transition ${
                  isActive
                    ? "border-neutral-900 bg-neutral-50 shadow-sm ring-1 ring-neutral-900/15"
                    : "border-neutral-200 bg-white hover:border-neutral-400 hover:bg-neutral-50/60"
                }`}
              >
                <div class="flex items-start justify-between gap-2">
                  <div class="flex flex-wrap items-center gap-1 text-xs">
                    <span class="rounded-full bg-neutral-900 px-2 py-0.5 font-semibold text-white">
                      {formatSweetness(build.sweetnessPct)}
                    </span>
                    <span class="rounded-full border border-neutral-200 bg-white px-2 py-0.5 font-medium text-neutral-800">
                      {milkTypeLabel(build.milkType)}
                    </span>
                  </div>
                  {build.averageOverall != null && (
                    <span
                      class={`shrink-0 rounded px-1.5 py-0.5 text-xs font-semibold tabular-nums ${
                        scoreChipClass(build.averageOverall)
                      }`}
                    >
                      {formatAverage(build.averageOverall)}
                    </span>
                  )}
                </div>

                <p class="mt-2 text-xs font-medium text-neutral-800">
                  {formatToppingsList(build.toppings)}
                </p>

                <p class="mt-2 text-[11px] text-neutral-500">
                  {pluralize(build.reviewersCount, "drinker")}
                  {build.reviewsCount !== build.reviewersCount
                    ? ` · ${pluralize(build.reviewsCount, "visit")}`
                    : ""}
                </p>
              </a>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
