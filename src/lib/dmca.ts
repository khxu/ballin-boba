import type { Viewer } from "../auth/session.ts";
import type { EmailSendPayload, Env } from "../types.ts";
import {
  type BuiltSiteEmail,
  DEFAULT_CONTACT_EMAIL,
  EMAIL_RE,
  escapeHtml,
  sendSiteEmail,
} from "./site-email.ts";

export const DMCA_RATE_LIMIT_NAMESPACE = "dmca-rate-limit";

export const MAX_DMCA_NAME_LENGTH = 150;
export const MAX_DMCA_ORG_LENGTH = 150;
export const MAX_DMCA_EMAIL_LENGTH = 254;
export const MAX_DMCA_PHONE_LENGTH = 40;
export const MAX_DMCA_ADDRESS_LENGTH = 500;
export const MAX_DMCA_TEXT_LENGTH = 5000;
export const MAX_DMCA_SIGNATURE_LENGTH = 150;

export const DMCA_GOOD_FAITH_STATEMENT =
  "I have a good faith belief that the use of the material in the manner complained of is not authorized by the copyright owner, its agent, or the law.";

export const DMCA_ACCURACY_PERJURY_STATEMENT =
  "The information in this notification is accurate, and under penalty of perjury, I am the copyright owner or am authorized to act on behalf of the owner of an exclusive right that is allegedly infringed.";

export interface DmcaFormInput {
  fullName: string;
  organization: string;
  email: string;
  phone: string;
  mailingAddress: string;
  copyrightedWork: string;
  infringingUrls: string;
  infringingDescription: string;
  goodFaithBelief: boolean;
  accuracyPerjury: boolean;
  signature: string;
}

export type DmcaFieldName = keyof DmcaFormInput;
export type DmcaFieldErrors = Partial<Record<DmcaFieldName, string>>;

export interface DmcaValidationResult {
  ok: boolean;
  isSpam: boolean;
  input: DmcaFormInput;
  errors: DmcaFieldErrors;
}

function readSingleLine(form: FormData, key: string): string {
  return String(form.get(key) ?? "").replace(/[\r\n\t]+/g, " ").trim();
}

function readMultiLine(form: FormData, key: string): string {
  return String(form.get(key) ?? "").replace(/\r\n?/g, "\n").trim();
}

function readCheckbox(form: FormData, key: string): boolean {
  const value = String(form.get(key) ?? "").trim().toLowerCase();
  return value === "on" || value === "1" || value === "true";
}

/**
 * Validates a `/dmca` takedown notice submission against 17 U.S.C. § 512(c)(3)
 * required elements. Always returns normalized input so invalid submissions
 * can re-render with the claimant's entries preserved.
 */
export function validateDmcaForm(form: FormData): DmcaValidationResult {
  const honeypot = readSingleLine(form, "website");

  const input: DmcaFormInput = {
    fullName: readSingleLine(form, "fullName"),
    organization: readSingleLine(form, "organization"),
    email: readSingleLine(form, "email"),
    phone: readSingleLine(form, "phone"),
    mailingAddress: readMultiLine(form, "mailingAddress"),
    copyrightedWork: readMultiLine(form, "copyrightedWork"),
    infringingUrls: readMultiLine(form, "infringingUrls"),
    infringingDescription: readMultiLine(form, "infringingDescription"),
    goodFaithBelief: readCheckbox(form, "goodFaithBelief"),
    accuracyPerjury: readCheckbox(form, "accuracyPerjury"),
    signature: readSingleLine(form, "signature"),
  };

  if (honeypot !== "") {
    return { ok: false, isSpam: true, input, errors: {} };
  }

  const errors: DmcaFieldErrors = {};

  if (!input.fullName) {
    errors.fullName = "Enter your full legal name.";
  } else if (input.fullName.length > MAX_DMCA_NAME_LENGTH) {
    errors.fullName = `Keep your name under ${MAX_DMCA_NAME_LENGTH} characters.`;
  }

  if (input.organization.length > MAX_DMCA_ORG_LENGTH) {
    errors.organization = `Keep the organization name under ${MAX_DMCA_ORG_LENGTH} characters.`;
  }

  if (!input.email) {
    errors.email = "Enter your email address.";
  } else if (input.email.length > MAX_DMCA_EMAIL_LENGTH || !EMAIL_RE.test(input.email)) {
    errors.email = "That email address doesn't look right.";
  }

  if (!input.phone) {
    errors.phone = "Enter your telephone number.";
  } else if (input.phone.length > MAX_DMCA_PHONE_LENGTH) {
    errors.phone = `Keep your telephone number under ${MAX_DMCA_PHONE_LENGTH} characters.`;
  } else if (input.phone.replace(/\D/g, "").length < 7) {
    errors.phone = "Enter a valid telephone number.";
  }

  if (!input.mailingAddress) {
    errors.mailingAddress = "Enter your mailing address.";
  } else if (input.mailingAddress.length > MAX_DMCA_ADDRESS_LENGTH) {
    errors.mailingAddress = `Keep your mailing address under ${MAX_DMCA_ADDRESS_LENGTH} characters.`;
  }

  if (!input.copyrightedWork) {
    errors.copyrightedWork = "Identify the copyrighted work(s) you claim have been infringed.";
  } else if (input.copyrightedWork.length > MAX_DMCA_TEXT_LENGTH) {
    errors.copyrightedWork = `Keep this description under ${MAX_DMCA_TEXT_LENGTH} characters.`;
  }

  if (!input.infringingUrls) {
    errors.infringingUrls =
      "Provide the URL(s) or sufficient information to locate the material on Ballin Boba.";
  } else if (input.infringingUrls.length > MAX_DMCA_TEXT_LENGTH) {
    errors.infringingUrls = `Keep the location details under ${MAX_DMCA_TEXT_LENGTH} characters.`;
  }

  if (!input.infringingDescription) {
    errors.infringingDescription = "Identify the specific material you request we remove.";
  } else if (input.infringingDescription.length > MAX_DMCA_TEXT_LENGTH) {
    errors.infringingDescription = `Keep this description under ${MAX_DMCA_TEXT_LENGTH} characters.`;
  }

  if (!input.goodFaithBelief) {
    errors.goodFaithBelief = "You must confirm the good faith belief statement.";
  }

  if (!input.accuracyPerjury) {
    errors.accuracyPerjury =
      "You must confirm the accuracy and authority statement under penalty of perjury.";
  }

  if (!input.signature) {
    errors.signature = "Type your full legal name as your electronic signature.";
  } else if (input.signature.length > MAX_DMCA_SIGNATURE_LENGTH) {
    errors.signature = `Keep your signature under ${MAX_DMCA_SIGNATURE_LENGTH} characters.`;
  }

  return {
    ok: Object.keys(errors).length === 0,
    isSpam: false,
    input,
    errors,
  };
}

/** Formats plain-text and HTML email payloads for a DMCA takedown notice. */
export function buildDmcaEmail(params: {
  input: DmcaFormInput;
  viewer: Viewer | null;
  isPreview: boolean;
}): BuiltSiteEmail {
  const { input, viewer, isPreview } = params;
  const prefix = isPreview
    ? "[Ballin Boba Preview DMCA Takedown Notice]"
    : "[Ballin Boba DMCA Takedown Notice]";
  const subject = `${prefix} ${input.fullName}`;
  const submittedAt = new Date().toISOString();

  const replyTo: EmailSendPayload["replyTo"] = {
    email: input.email,
    name: input.fullName,
  };

  const accountSummary = viewer
    ? viewer.name
      ? `${viewer.name} <${viewer.email}> (signed-in user ${viewer.id})`
      : `${viewer.email} (signed-in user ${viewer.id})`
    : "Not signed in";

  const text = [
    "New DMCA Takedown Notice submitted via Ballin Boba (/dmca)",
    "",
    `Submitted (UTC): ${submittedAt}`,
    `Signed-in account: ${accountSummary}`,
    "",
    "=== CLAIMANT CONTACT INFORMATION ===",
    `Full legal name: ${input.fullName}`,
    ...(input.organization ? [`Organization: ${input.organization}`] : []),
    `Email: ${input.email}`,
    `Telephone: ${input.phone}`,
    "Mailing address:",
    input.mailingAddress,
    "",
    "=== COPYRIGHTED WORK(S) CLAIMED TO BE INFRINGED ===",
    input.copyrightedWork,
    "",
    "=== LOCATION / URL(S) OF ALLEGEDLY INFRINGING MATERIAL ===",
    input.infringingUrls,
    "",
    "=== DESCRIPTION OF ALLEGEDLY INFRINGING MATERIAL ===",
    input.infringingDescription,
    "",
    "=== STATUTORY STATEMENTS CONFIRMED (17 U.S.C. § 512(c)(3)) ===",
    `[x] ${DMCA_GOOD_FAITH_STATEMENT}`,
    `[x] ${DMCA_ACCURACY_PERJURY_STATEMENT}`,
    "",
    "=== ELECTRONIC SIGNATURE ===",
    `Signature: ${input.signature}`,
    `Date (UTC): ${submittedAt}`,
  ].join("\n");

  const metaRow = (label: string, value: string, preWrap = false) =>
    `<tr><td style="padding:3px 14px 3px 0;color:#664c38;vertical-align:top;white-space:nowrap"><strong>${escapeHtml(label)}</strong></td><td style="padding:3px 0${preWrap ? ";white-space:pre-wrap" : ""}">${escapeHtml(value)}</td></tr>`;

  const sectionBlock = (heading: string, body: string) =>
    `<h3 style="margin:18px 0 6px;font-size:13px;text-transform:uppercase;letter-spacing:0.04em;color:#664c38">${escapeHtml(heading)}</h3>` +
    `<div style="white-space:pre-wrap;font-size:14px;background:#f7f0e6;border:1px solid #decab2;border-radius:6px;padding:10px 12px">${escapeHtml(body)}</div>`;

  const html = [
    `<div style="font-family:system-ui,-apple-system,sans-serif;color:#241911;line-height:1.5;max-width:680px">`,
    `<p style="margin:0 0 12px;font-size:13px;color:#664c38">New <strong>DMCA Takedown Notice</strong> submitted via <strong>Ballin Boba</strong> (<code>/dmca</code>)</p>`,
    `<table style="border-collapse:collapse;font-size:14px;margin-bottom:16px">`,
    metaRow("Submitted (UTC)", submittedAt),
    metaRow("Signed-in account", accountSummary),
    metaRow("Full legal name", input.fullName),
    ...(input.organization ? [metaRow("Organization", input.organization)] : []),
    metaRow("Email", input.email),
    metaRow("Telephone", input.phone),
    metaRow("Mailing address", input.mailingAddress, true),
    `</table>`,
    `<hr style="border:none;border-top:1px solid #decab2;margin:16px 0" />`,
    sectionBlock("Copyrighted Work(s) Claimed to Be Infringed", input.copyrightedWork),
    sectionBlock("Location / URL(s) of Allegedly Infringing Material", input.infringingUrls),
    sectionBlock("Description of Allegedly Infringing Material", input.infringingDescription),
    `<h3 style="margin:18px 0 6px;font-size:13px;text-transform:uppercase;letter-spacing:0.04em;color:#664c38">Statutory Statements Confirmed (17 U.S.C. § 512(c)(3))</h3>`,
    `<ul style="margin:0;padding-left:18px;font-size:14px">`,
    `<li style="margin-bottom:6px">&#9745; ${escapeHtml(DMCA_GOOD_FAITH_STATEMENT)}</li>`,
    `<li>&#9745; ${escapeHtml(DMCA_ACCURACY_PERJURY_STATEMENT)}</li>`,
    `</ul>`,
    `<h3 style="margin:18px 0 6px;font-size:13px;text-transform:uppercase;letter-spacing:0.04em;color:#664c38">Electronic Signature</h3>`,
    `<p style="margin:0;font-size:15px"><strong>${escapeHtml(input.signature)}</strong> <span style="color:#664c38;font-size:13px">(${escapeHtml(submittedAt)})</span></p>`,
    `</div>`,
  ].join("");

  return { subject, text, html, replyTo };
}

/** Sends a DMCA takedown notice email via Cloudflare Email Service (and logs locally). */
export async function sendDmcaEmail(
  env: Env,
  requestUrl: string,
  message: BuiltSiteEmail,
): Promise<void> {
  const to = env.DMCA_EMAIL?.trim() || env.CONTACT_EMAIL?.trim() || DEFAULT_CONTACT_EMAIL;
  await sendSiteEmail(env, requestUrl, message, {
    to,
    logLabel: "Ballin Boba DMCA email",
  });
}
