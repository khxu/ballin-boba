import type { Viewer } from "../auth/session.ts";
import type { EmailSendPayload, Env } from "../types.ts";
import {
  type BuiltSiteEmail,
  DEFAULT_CONTACT_EMAIL,
  EMAIL_RE,
  escapeHtml,
  sendSiteEmail,
} from "./site-email.ts";

export const CONTACT_RATE_LIMIT_NAMESPACE = "contact-rate-limit";

export const MAX_CONTACT_SUBJECT_LENGTH = 150;
export const MAX_CONTACT_BODY_LENGTH = 5000;
export const MAX_CONTACT_EMAIL_LENGTH = 254;

export interface ContactFormInput {
  subject: string;
  body: string;
  replyEmail: string;
}

export type ContactFieldErrors = Partial<Record<"subject" | "body" | "replyEmail", string>>;

export interface ContactValidationResult {
  ok: boolean;
  isSpam: boolean;
  input: ContactFormInput;
  errors: ContactFieldErrors;
}

/**
 * Validates a `/contact` form submission.
 *
 * Always returns the normalized `input` alongside field errors so invalid
 * submissions can re-render with the visitor's text preserved.
 */
export function validateContactForm(
  form: FormData,
  options: { allowReplyEmail: boolean },
): ContactValidationResult {
  const honeypot = String(form.get("website") ?? "").trim();
  const subject = String(form.get("subject") ?? "").replace(/[\r\n\t]+/g, " ").trim();
  const body = String(form.get("body") ?? "").replace(/\r\n?/g, "\n").trim();
  const replyEmail = options.allowReplyEmail
    ? String(form.get("replyEmail") ?? "").trim()
    : "";

  const input: ContactFormInput = { subject, body, replyEmail };

  if (honeypot !== "") {
    return { ok: false, isSpam: true, input, errors: {} };
  }

  const errors: ContactFieldErrors = {};

  if (!subject) {
    errors.subject = "Enter a subject line.";
  } else if (subject.length > MAX_CONTACT_SUBJECT_LENGTH) {
    errors.subject = `Keep the subject under ${MAX_CONTACT_SUBJECT_LENGTH} characters.`;
  }

  if (!body) {
    errors.body = "Enter a message.";
  } else if (body.length > MAX_CONTACT_BODY_LENGTH) {
    errors.body = `Keep the message under ${MAX_CONTACT_BODY_LENGTH} characters.`;
  }

  if (replyEmail !== "") {
    if (replyEmail.length > MAX_CONTACT_EMAIL_LENGTH || !EMAIL_RE.test(replyEmail)) {
      errors.replyEmail = "That email address doesn't look right.";
    }
  }

  return {
    ok: Object.keys(errors).length === 0,
    isSpam: false,
    input,
    errors,
  };
}

/** Formats plain-text and HTML email payloads for a contact form submission. */
export function buildContactEmail(params: {
  input: ContactFormInput;
  viewer: Viewer | null;
  isPreview: boolean;
}): BuiltSiteEmail {
  const { input, viewer, isPreview } = params;
  const prefix = isPreview ? "[Ballin Boba Preview Contact]" : "[Ballin Boba Contact]";
  const subject = `${prefix} ${input.subject}`;
  const submittedAt = new Date().toISOString();

  let replyTo: EmailSendPayload["replyTo"];
  let senderSummary: string;

  if (viewer) {
    replyTo = viewer.name ? { email: viewer.email, name: viewer.name } : viewer.email;
    senderSummary = viewer.name
      ? `${viewer.name} <${viewer.email}> (signed-in user ${viewer.id})`
      : `${viewer.email} (signed-in user ${viewer.id})`;
  } else if (input.replyEmail) {
    replyTo = input.replyEmail;
    senderSummary = `Anonymous visitor (reply-to: ${input.replyEmail})`;
  } else {
    senderSummary = "Anonymous visitor (no reply email provided)";
  }

  const text = [
    "New contact form submission from Ballin Boba (/contact)",
    "",
    `From: ${senderSummary}`,
    `Subject: ${input.subject}`,
    `Submitted (UTC): ${submittedAt}`,
    "",
    "---",
    "",
    input.body,
  ].join("\n");

  const metaRow = (label: string, value: string) =>
    `<tr><td style="padding:3px 14px 3px 0;color:#664c38;vertical-align:top;white-space:nowrap"><strong>${escapeHtml(label)}</strong></td><td style="padding:3px 0">${escapeHtml(value)}</td></tr>`;

  const html = [
    `<div style="font-family:system-ui,-apple-system,sans-serif;color:#241911;line-height:1.5;max-width:640px">`,
    `<p style="margin:0 0 12px;font-size:13px;color:#664c38">New contact form submission from <strong>Ballin Boba</strong> (<code>/contact</code>)</p>`,
    `<table style="border-collapse:collapse;font-size:14px;margin-bottom:16px">`,
    metaRow("From", senderSummary),
    metaRow("Subject", input.subject),
    metaRow("Submitted (UTC)", submittedAt),
    `</table>`,
    `<hr style="border:none;border-top:1px solid #decab2;margin:16px 0" />`,
    `<div style="white-space:pre-wrap;font-size:15px">${escapeHtml(input.body)}</div>`,
    `</div>`,
  ].join("");

  return { subject, text, html, replyTo };
}

/** Sends a contact form email via Cloudflare Email Service (and logs locally). */
export async function sendContactEmail(
  env: Env,
  requestUrl: string,
  message: BuiltSiteEmail,
): Promise<void> {
  await sendSiteEmail(env, requestUrl, message, {
    to: env.CONTACT_EMAIL?.trim() || DEFAULT_CONTACT_EMAIL,
    logLabel: "Ballin Boba contact email",
  });
}
