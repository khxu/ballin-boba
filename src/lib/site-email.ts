import type { EmailSendPayload, Env } from "../types.ts";

export const DEFAULT_CONTACT_EMAIL = "kevin.hanjie.xu@gmail.com";
export const FORM_RATE_LIMIT_MAX = 5;
export const FORM_RATE_LIMIT_WINDOW_MINUTES = 60;

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface BuiltSiteEmail {
  subject: string;
  text: string;
  html: string;
  replyTo?: EmailSendPayload["replyTo"];
}

function isLocalUrl(rawUrl: string): boolean {
  try {
    const { hostname } = new URL(rawUrl);
    return hostname === "localhost" || hostname === "127.0.0.1";
  } catch {
    return false;
  }
}

export function escapeHtml(raw: string): string {
  return raw
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/** Extracts the client IP from Cloudflare/proxy headers. */
export function extractClientIp(headers: Headers): string {
  const cfIp = headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp;

  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }

  return "unknown";
}

/** Produces a salted SHA-256 hex digest of the client IP for rate limiting. */
export async function hashClientIp(
  ip: string,
  secret?: string,
  namespace = "contact-rate-limit",
): Promise<string> {
  const salt = secret || "ballin-boba-local-dev-secret-change-me";
  const bytes = new TextEncoder().encode(`${namespace}:${salt}:${ip}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Checks whether the hashed IP is within the hourly public form submission limit. */
export async function checkFormRateLimit(
  db: D1Database,
  ipHash: string,
): Promise<{ allowed: boolean; count: number }> {
  const windowModifier = `-${FORM_RATE_LIMIT_WINDOW_MINUTES} minutes`;
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS count
       FROM ContactRateLimits
       WHERE ipHash = ? AND createdAt >= datetime('now', ?)`,
    )
    .bind(ipHash, windowModifier)
    .first<{ count: number }>();

  const count = Number(row?.count ?? 0);
  return { allowed: count < FORM_RATE_LIMIT_MAX, count };
}

/** Records a submission for rate limiting and opportunistically prunes rows older than 24h. */
export async function recordFormSubmission(db: D1Database, ipHash: string): Promise<void> {
  await db.batch([
    db.prepare(`DELETE FROM ContactRateLimits WHERE createdAt < datetime('now', '-24 hours')`),
    db.prepare(`INSERT INTO ContactRateLimits (ipHash) VALUES (?)`).bind(ipHash),
  ]);
}

/** Sends a site form email via Cloudflare Email Service (and logs locally). */
export async function sendSiteEmail(
  env: Env,
  requestUrl: string,
  message: BuiltSiteEmail,
  options: { to?: string; logLabel?: string } = {},
): Promise<void> {
  const to = options.to?.trim() || env.CONTACT_EMAIL?.trim() || DEFAULT_CONTACT_EMAIL;
  const logLabel = options.logLabel || "Ballin Boba site email";
  const local = isLocalUrl(requestUrl);

  if (local) {
    const replyLabel = typeof message.replyTo === "string"
      ? message.replyTo
      : message.replyTo
      ? `${message.replyTo.name ?? ""} <${message.replyTo.email}>`.trim()
      : "(none)";
    console.log(
      `\n[${logLabel}]\nTo: ${to}\nReply-To: ${replyLabel}\nSubject: ${message.subject}\n\n${message.text}\n`,
    );
  }

  if (env.EMAIL && env.EMAIL_FROM) {
    await env.EMAIL.send({
      to,
      from: { email: env.EMAIL_FROM, name: "Ballin Boba" },
      ...(message.replyTo ? { replyTo: message.replyTo } : {}),
      subject: message.subject,
      text: message.text,
      html: message.html,
    });
    return;
  }

  if (local) return;

  throw new Error(
    "EMAIL_FROM is not configured. Onboard ballinboba.com in Cloudflare Email Sending and set EMAIL_FROM to send site emails.",
  );
}
