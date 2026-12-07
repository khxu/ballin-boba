import type { Env } from "../types.ts";

/**
 * Parses comma-separated `ADMIN_EMAILS` into normalized lowercase email addresses.
 *
 * Because Ballin Boba is magic-link-only, signing in with one of these
 * addresses proves control of that inbox. Evaluation happens live per request
 * so admin additions or removals never depend on cached session cookies.
 */
export function getAdminEmails(env: Env): string[] {
  const raw = env.ADMIN_EMAILS?.trim();
  if (!raw) return [];
  const seen = new Set<string>();
  const emails: string[] = [];
  for (const part of raw.split(",")) {
    const normalized = part.trim().toLowerCase();
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    emails.push(normalized);
  }
  return emails;
}

export function isAdminEmail(email: string | null | undefined, env: Env): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  if (!normalized) return false;
  return getAdminEmails(env).includes(normalized);
}
