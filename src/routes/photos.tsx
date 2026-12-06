import { Hono, type Context } from "hono";
import { r2KeyFromFilename } from "../lib/photos.ts";
import type { AppEnv } from "../types.ts";

/**
 * Serves user-uploaded review photos directly from Cloudflare R2 with
 * immutable caching and strict content-type / nosniff / CSP headers.
 */
export const photoRoutes = new Hono<AppEnv>();

async function serveR2Photo(c: Context<AppEnv>, r2Key: string | null) {
  if (!r2Key) return c.text("Not found", 404);

  const object = await c.env.PHOTOS.get(r2Key);
  if (!object) return c.text("Not found", 404);

  const etag = object.httpEtag;
  const ifNoneMatch = c.req.header("if-none-match");
  if (ifNoneMatch && etag && ifNoneMatch === etag) {
    return new Response(null, {
      status: 304,
      headers: {
        etag,
        "cache-control": "public, max-age=31536000, immutable",
      },
    });
  }

  const headers = new Headers();
  headers.set("content-type", object.httpMetadata?.contentType ?? "application/octet-stream");
  headers.set("cache-control", "public, max-age=31536000, immutable");
  headers.set("x-content-type-options", "nosniff");
  headers.set("content-security-policy", "default-src 'none'");
  if (etag) headers.set("etag", etag);

  return new Response(object.body, { status: 200, headers });
}

photoRoutes.get("/photos/:filename", (c) =>
  serveR2Photo(c, r2KeyFromFilename(c.req.param("filename"))));
