import { Hono } from "hono";
import { csrf } from "hono/csrf";

import { createAuth } from "./auth/auth.ts";
import { getViewer, sessionMiddleware } from "./auth/session.ts";
import { Layout } from "./components/Layout.tsx";
import { RESERVED_SLUGS as RESERVED_SLUG_SET } from "./db/catalog.ts";
import { cityMiddleware, getActiveCity, getCities } from "./lib/city-context.ts";
import { adminRoutes } from "./routes/admin.tsx";
import { authRoutes } from "./routes/auth-pages.tsx";
import { contactRoutes } from "./routes/contact.tsx";
import { dmcaRoutes } from "./routes/dmca.tsx";
import { legalRoutes } from "./routes/legal.tsx";
import { pageRoutes } from "./routes/pages.tsx";
import { photoRoutes } from "./routes/photos.tsx";
import { reviewRoutes } from "./routes/reviews.tsx";
import { shopRoutes } from "./routes/shops.tsx";
import type { AppEnv } from "./types.ts";

const app = new Hono<AppEnv>();

app.onError((err, c) => {
  console.error(err);
  return c.text("Internal Server Error", 500);
});

// Canonicalize `www.ballinboba.com` -> `ballinboba.com` so auth cookies and
// magic-link callbacks always land on the apex domain.
app.use("*", async (c, next) => {
  const url = new URL(c.req.url);
  if (url.hostname === "www.ballinboba.com") {
    url.hostname = "ballinboba.com";
    return c.redirect(url.toString(), 301);
  }
  await next();
  if (c.env.APP_ENV === "preview") {
    c.header("X-Robots-Tag", "noindex, nofollow");
  }
});

// Better Auth endpoints (e.g. `/api/auth/magic-link/verify`).
app.on(["GET", "POST"], "/api/auth/*", (c) => {
  const auth = createAuth(c.env, c.req.url);
  return auth.handler(c.req.raw);
});

// Origin check for mutating form submissions (on top of SameSite=Lax cookies).
app.use("*", csrf());

// Resolve signed-in viewer and active city once per request.
app.use("*", sessionMiddleware());
app.use("*", cityMiddleware());

// Registration order matters: fixed routes and deeper review routes come before
// `/:shopSlug` catch-alls.
app.route("/", photoRoutes);
app.route("/", authRoutes);
app.route("/", adminRoutes);
app.route("/", legalRoutes);
app.route("/", contactRoutes);
app.route("/", dmcaRoutes);
app.route("/", pageRoutes);
app.route("/", reviewRoutes);
app.route("/", shopRoutes);

app.notFound((c) => {
  return c.html(
    <Layout
      title="Not found"
      viewer={getViewer(c)}
      currentPath={c.req.path}
      activeCity={getActiveCity(c)}
      cities={getCities(c)}
    >
      <h1 class="text-2xl font-bold">Page not found</h1>
      <p class="mt-2 text-neutral-700">
        We couldn’t find that boba shop or drink.{" "}
        <a href="/" class="underline">Back to home</a>.
      </p>
    </Layout>,
    404,
  );
});

export const RESERVED_SLUGS = [...RESERVED_SLUG_SET];

export default app;
