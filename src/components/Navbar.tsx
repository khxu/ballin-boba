import type { Viewer } from "../auth/session.ts";
import { signInPath } from "../auth/session.ts";
import { type CityWithStats, formatCityLabel } from "../db/cities.ts";
import { displayName } from "../lib/format.ts";

/**
 * Brand logo, city switcher, core navigation (Shops, About), and sign-in state.
 */
export function Navbar(
  {
    viewer,
    currentPath,
    activeCity = null,
    cities = [],
  }: {
    viewer: Viewer | null;
    currentPath: string;
    activeCity?: CityWithStats | null;
    cities?: CityWithStats[];
  },
) {
  const navClass = (active: boolean) =>
    active
      ? "text-base font-semibold text-neutral-900"
      : "text-base text-neutral-600 hover:text-neutral-900";

  const isGlobal = currentPath === "/all";
  const isDirectory = currentPath === "/cities";
  const isShopsSection =
    currentPath === "/" ||
    isGlobal ||
    isDirectory ||
    currentPath.startsWith("/cities/") ||
    currentPath.startsWith("/shops/");

  const switcherLabel = isGlobal
    ? "All cities"
    : isDirectory
    ? "Cities"
    : activeCity
    ? activeCity.name
    : "Cities";

  return (
    <header class="boba-header border-b border-neutral-200">
      <nav class="mx-auto flex max-w-5xl flex-wrap items-center gap-x-5 gap-y-3 px-4 py-4">
        <a href="/" class="flex items-center gap-2.5">
          <img
            src="/favicon.svg"
            alt=""
            class="h-11 w-11 rounded-lg border border-neutral-200 bg-white object-contain p-0.5 shadow-sm"
          />
          <span class="text-xl font-bold tracking-tight">Ballin Boba</span>
        </a>

        {cities.length > 0 && (
          <details class="city-switcher relative">
            <summary
              class="flex cursor-pointer list-none items-center gap-1.5 rounded-full border border-neutral-300 bg-white px-3 py-1 text-sm font-medium text-neutral-800 shadow-sm hover:border-neutral-400 hover:bg-neutral-50"
              aria-label="Switch city"
            >
              <span aria-hidden="true">{isGlobal ? "🌐" : "📍"}</span>
              <span>{switcherLabel}</span>
              <span aria-hidden="true" class="text-[10px] text-neutral-500">▾</span>
            </summary>
            <div class="absolute left-0 z-30 mt-2 w-60 rounded-xl border border-neutral-200 bg-white p-1.5 shadow-lg">
              <p class="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-neutral-400">
                Cities
              </p>
              <ul class="space-y-0.5">
                {cities.map((city) => {
                  const isCurrent = !isGlobal && !isDirectory && activeCity?.slug === city.slug;
                  return (
                    <li key={city.slug}>
                      <a
                        href={`/cities/${city.slug}`}
                        class={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-sm ${
                          isCurrent
                            ? "bg-neutral-900 font-medium text-white"
                            : "text-neutral-700 hover:bg-neutral-100 hover:text-neutral-900"
                        }`}
                      >
                        <span class="truncate">{formatCityLabel(city)}</span>
                        <span
                          class={`shrink-0 text-xs tabular-nums ${
                            isCurrent ? "text-neutral-300" : "text-neutral-400"
                          }`}
                        >
                          {city.shopCount}
                        </span>
                      </a>
                    </li>
                  );
                })}
              </ul>
              <div class="my-1.5 border-t border-neutral-100" />
              <a
                href="/all"
                class={`flex items-center justify-between rounded-lg px-2.5 py-1.5 text-sm ${
                  isGlobal
                    ? "bg-neutral-900 font-medium text-white"
                    : "text-neutral-700 hover:bg-neutral-100 hover:text-neutral-900"
                }`}
              >
                <span>🌐 All cities</span>
              </a>
              <a
                href="/cities"
                class="block rounded-lg px-2.5 py-1.5 text-xs text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900"
              >
                Browse city directory
              </a>
              <a
                href={viewer ? "/shops/new" : signInPath("/shops/new")}
                class="block rounded-lg px-2.5 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-100 hover:text-neutral-900"
              >
                + Add a shop or city
              </a>
            </div>
          </details>
        )}

        <a href="/" class={navClass(isShopsSection)}>Shops</a>
        <a href="/about" class={navClass(currentPath === "/about")}>About</a>

        <div class="ml-auto flex items-center gap-3 text-sm">
          {viewer
            ? (
              <>
                <span class="font-medium text-neutral-800">{displayName(viewer.name)}</span>
                <a
                  href="/account"
                  class={currentPath === "/account"
                    ? "text-neutral-900 underline"
                    : "text-neutral-500 hover:text-neutral-900"}
                >
                  Account
                </a>
                <form method="post" action="/sign-out" class="m-0">
                  <button
                    type="submit"
                    class="rounded border border-neutral-300 px-2 py-1 hover:bg-neutral-50"
                  >
                    Sign out
                  </button>
                </form>
              </>
            )
            : (
              <a
                href={signInPath(currentPath)}
                class="rounded bg-neutral-900 px-3 py-1.5 font-medium text-white hover:bg-neutral-700"
              >
                Sign in
              </a>
            )}
        </div>
      </nav>
    </header>
  );
}
