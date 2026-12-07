import type { Context } from "hono";
import type { AppEnv } from "../types.ts";
import { isAdminEmail } from "./admin.ts";
import { createAuth } from "./auth.ts";

export interface Viewer {
  id: string;
  email: string;
  name: string | null;
  image: string | null;
  isAdmin: boolean;
}

/**
 * True when the request carries a Better Auth session cookie worth resolving.
 * Handles both unprefixed (localhost HTTP) and `__Secure-` / `__Host-` (HTTPS).
 */
function hasSessionCookie(cookieHeader: string | null): boolean {
  if (!cookieHeader) return false;
  return /(^|;\s*)(__Secure-|__Host-)?better-auth\./i.test(cookieHeader);
}

/**
 * Loads the signed-in viewer once per request. Skipped for asset, photo, and
 * Better Auth API requests.
 */
export function sessionMiddleware() {
  return async (c: Context<AppEnv>, next: () => Promise<void>) => {
    c.set("viewer", null);

    if (
      c.req.path.startsWith("/assets/") ||
      c.req.path.startsWith("/photos/") ||
      c.req.path.startsWith("/api/")
    ) {
      await next();
      return;
    }

    const cookieHeader = c.req.header("cookie") ?? null;
    if (hasSessionCookie(cookieHeader)) {
      try {
        const auth = createAuth(c.env, c.req.url);
        const session = await auth.api.getSession({ headers: c.req.raw.headers });
        if (session?.user) {
          c.set("viewer", {
            id: session.user.id,
            email: session.user.email,
            name: session.user.name?.trim() || null,
            image: session.user.image ?? null,
            isAdmin: isAdminEmail(session.user.email, c.env),
          });
        }
      } catch (err) {
        console.error("Failed to read session", err);
      }
    }

    await next();
  };
}

export function getViewer(c: Context<AppEnv>): Viewer | null {
  return c.get("viewer") ?? null;
}

/** Only allow redirects to our own pages (single leading slash, no backslashes). */
export function safeNext(raw: string | undefined | null, fallback = "/"): string {
  if (!raw) return fallback;
  if (!raw.startsWith("/") || raw.startsWith("//")) return fallback;
  if (raw.includes("\\")) return fallback;
  return raw;
}

export function signInPath(next: string): string {
  return `/sign-in?next=${encodeURIComponent(safeNext(next))}`;
}
