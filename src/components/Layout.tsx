import type { Viewer } from "../auth/session.ts";
import type { CityWithStats } from "../db/cities.ts";
import { Navbar } from "./Navbar.tsx";

/** The HTML shell every page renders into. */
export function Layout(
  {
    title,
    viewer,
    currentPath,
    activeCity = null,
    cities = [],
    children,
  }: {
    title: string;
    viewer: Viewer | null;
    currentPath: string;
    activeCity?: CityWithStats | null;
    cities?: CityWithStats[];
    children?: unknown;
  },
) {
  const fullTitle = title === "Ballin Boba" ? "Ballin Boba" : `${title} · Ballin Boba`;
  const description = activeCity
    ? `Rate boba in ${activeCity.name} across 9 dimensions — segregated by sweetness %, milk type, and toppings.`
    : "Rate boba across 9 dimensions — segregated by sweetness %, milk type, and toppings.";

  return (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{fullTitle}</title>
        <meta name="description" content={description} />
        <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
        <link rel="stylesheet" href="/ratings.css" />
        <link rel="stylesheet" href="/photos.css" />
        <link rel="stylesheet" href="/score-explorer.css" />
        <link rel="stylesheet" href="/theme.css" />
        <script src="https://cdn.twind.style" crossorigin="anonymous"></script>
      </head>
      <body class="boba-theme min-h-screen font-sans">
        {!currentPath.startsWith("/sign-in")
          ? (
            <Navbar
              viewer={viewer}
              currentPath={currentPath}
              activeCity={activeCity}
              cities={cities}
            />
          )
          : (
            <header class="mx-auto flex max-w-5xl items-center justify-between px-4 pt-4">
              <a href="/" class="flex items-center gap-2 text-sm font-semibold text-neutral-800 hover:text-neutral-950">
                <img
                  src="/favicon.svg"
                  alt=""
                  class="h-8 w-8 rounded border border-neutral-200 bg-white object-contain p-0.5"
                />
                <span>Ballin Boba</span>
              </a>
            </header>
          )}
        <main class="mx-auto max-w-5xl px-4 py-8">{children}</main>
        <footer class="mx-auto max-w-5xl px-4 pb-10 text-sm text-neutral-600">
          <p>
            Ballin Boba — 9-dimension boba ratings by exact drink order.{" "}
            <a href="/cities" class="underline hover:text-neutral-900">Cities</a>{" "}
            · <a href="/all" class="underline hover:text-neutral-900">All cities</a>{" "}
            · <a href="/about" class="underline hover:text-neutral-900">How ratings work</a>{" "}
            · <a href="/contact" class="underline hover:text-neutral-900">Contact</a>{" "}
            · <a href="/terms" class="underline hover:text-neutral-900">Terms of Use</a>{" "}
            · <a href="/privacy" class="underline hover:text-neutral-900">Privacy Policy</a>{" "}
            · <a href="/dmca" class="underline hover:text-neutral-900">DMCA</a>
          </p>
        </footer>
      </body>
    </html>
  );
}
