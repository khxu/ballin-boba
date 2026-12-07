import { Hono } from "hono";
import { getViewer, type Viewer } from "../auth/session.ts";
import { Layout } from "../components/Layout.tsx";
import type { CityWithStats } from "../db/cities.ts";
import { recordModerationLog } from "../db/moderation.ts";
import { getActiveCity, getCities } from "../lib/city-context.ts";
import {
  buildContactEmail,
  CONTACT_RATE_LIMIT_NAMESPACE,
  type ContactFieldErrors,
  type ContactFormInput,
  MAX_CONTACT_BODY_LENGTH,
  MAX_CONTACT_EMAIL_LENGTH,
  MAX_CONTACT_SUBJECT_LENGTH,
  sendContactEmail,
  validateContactForm,
} from "../lib/contact.ts";
import { moderateContent } from "../lib/moderation.ts";
import {
  checkFormRateLimit,
  extractClientIp,
  hashClientIp,
  recordFormSubmission,
} from "../lib/site-email.ts";
import type { AppEnv } from "../types.ts";

export const contactRoutes = new Hono<AppEnv>();

const EMPTY_INPUT: ContactFormInput = {
  subject: "",
  body: "",
  replyEmail: "",
};

function ContactPage(
  {
    viewer,
    activeCity,
    cities,
    values = EMPTY_INPUT,
    errors = {},
    formError,
    sent = false,
  }: {
    viewer: Viewer | null;
    activeCity: CityWithStats | null;
    cities: CityWithStats[];
    values?: ContactFormInput;
    errors?: ContactFieldErrors;
    formError?: string;
    sent?: boolean;
  },
) {
  const errorCount = Object.keys(errors).length;

  return (
    <Layout
      title="Contact"
      viewer={viewer}
      currentPath="/contact"
      activeCity={activeCity}
      cities={cities}
    >
      <div class="mx-auto max-w-xl">
        <h1 class="text-2xl font-bold tracking-tight">Contact Us</h1>
        <p class="mt-2 text-sm text-neutral-600">
          Questions, feedback, shop suggestions, or partnership inquiries? Drop us a line.
        </p>

        {sent && (
          <div class="mt-5 rounded-lg border border-emerald-300 bg-emerald-50 p-4 text-sm text-emerald-900">
            <p class="font-medium">Thanks! Your message has been sent.</p>
            <p class="mt-1">
              <a href="/" class="underline hover:text-emerald-950">Back to boba shops</a>
            </p>
          </div>
        )}

        {formError && (
          <div class="mt-5 rounded-lg border border-rose-300 bg-rose-50 p-4 text-sm text-rose-900">
            {formError}
          </div>
        )}

        {errorCount > 0 && (
          <div class="mt-5 rounded-lg border border-rose-300 bg-rose-50 p-4 text-sm text-rose-900">
            <p class="font-medium">
              {errorCount === 1 ? "One thing needs fixing." : `${errorCount} things need fixing.`}
            </p>
            <p class="mt-0.5">Your message is still below — nothing was lost.</p>
          </div>
        )}

        <form
          method="post"
          action="/contact"
          class="mt-6 space-y-5 rounded-xl border border-neutral-200 bg-white p-6 shadow-sm"
        >
          {/* Honeypot field to catch automated form spam without adding user friction. */}
          <div
            aria-hidden="true"
            style={{
              position: "absolute",
              left: "-10000px",
              width: "1px",
              height: "1px",
              overflow: "hidden",
            }}
          >
            <label for="website">Website</label>
            <input
              id="website"
              name="website"
              type="text"
              tabindex={-1}
              autocomplete="off"
              value=""
            />
          </div>

          <div>
            <label for="subject" class="block text-sm font-medium text-neutral-800">
              Subject
            </label>
            <input
              id="subject"
              name="subject"
              type="text"
              required
              maxlength={MAX_CONTACT_SUBJECT_LENGTH}
              placeholder="Question, feedback, or boba shop suggestion"
              value={values.subject}
              class="mt-1 w-full rounded border border-neutral-300 bg-white px-3 py-2 text-sm"
            />
            {errors.subject && (
              <p class="mt-1 text-xs text-rose-700">{errors.subject}</p>
            )}
          </div>

          <div>
            <label for="body" class="block text-sm font-medium text-neutral-800">
              Message
            </label>
            <textarea
              id="body"
              name="body"
              rows={7}
              required
              maxlength={MAX_CONTACT_BODY_LENGTH}
              placeholder="Write your message here..."
              class="mt-1 w-full rounded border border-neutral-300 bg-white px-3 py-2 text-sm"
            >
              {values.body}
            </textarea>
            {errors.body && (
              <p class="mt-1 text-xs text-rose-700">{errors.body}</p>
            )}
          </div>

          {viewer
            ? (
              <p class="text-xs text-neutral-500">
                Signed in as <strong>{viewer.email}</strong> — we'll include this as the reply-to
                address.
              </p>
            )
            : (
              <div>
                <label for="replyEmail" class="block text-sm font-medium text-neutral-800">
                  Your email <span class="font-normal text-neutral-500">(optional)</span>
                </label>
                <input
                  id="replyEmail"
                  name="replyEmail"
                  type="email"
                  maxlength={MAX_CONTACT_EMAIL_LENGTH}
                  autocomplete="email"
                  placeholder="you@example.com"
                  value={values.replyEmail}
                  class="mt-1 w-full rounded border border-neutral-300 bg-white px-3 py-2 text-sm"
                />
                <p class="mt-1 text-xs text-neutral-500">
                  Leave your email if you'd like a reply.
                </p>
                {errors.replyEmail && (
                  <p class="mt-1 text-xs text-rose-700">{errors.replyEmail}</p>
                )}
              </div>
            )}

          <div class="pt-1">
            <button
              type="submit"
              class="rounded bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-700"
            >
              Send message
            </button>
          </div>
        </form>
      </div>
    </Layout>
  );
}

contactRoutes.get("/contact-us", (c) => c.redirect("/contact", 301));

contactRoutes.get("/contact", (c) => {
  return c.html(
    <ContactPage
      viewer={getViewer(c)}
      activeCity={getActiveCity(c)}
      cities={getCities(c)}
      sent={c.req.query("sent") === "1"}
    />,
  );
});

contactRoutes.post("/contact", async (c) => {
  const viewer = getViewer(c);
  const activeCity = getActiveCity(c);
  const cities = getCities(c);

  const form = await c.req.formData();
  const validation = validateContactForm(form, { allowReplyEmail: !viewer });

  if (validation.isSpam) {
    return c.redirect("/contact?sent=1", 303);
  }

  if (!validation.ok) {
    return c.html(
      <ContactPage
        viewer={viewer}
        activeCity={activeCity}
        cities={cities}
        values={validation.input}
        errors={validation.errors}
      />,
      400,
    );
  }

  const ipHash = await hashClientIp(
    extractClientIp(c.req.raw.headers),
    c.env.BETTER_AUTH_SECRET,
    CONTACT_RATE_LIMIT_NAMESPACE,
  );

  try {
    const rateLimit = await checkFormRateLimit(c.env.DB, ipHash);
    if (!rateLimit.allowed) {
      return c.html(
        <ContactPage
          viewer={viewer}
          activeCity={activeCity}
          cities={cities}
          values={validation.input}
          formError="You've sent several messages recently. Please wait a little while before sending another."
        />,
        429,
      );
    }
  } catch (err) {
    console.error("Failed to check contact rate limit", err);
  }

  const moderation = await moderateContent(c.env, {
    contentType: "contact_message",
    action: "create",
    userId: viewer?.id ?? null,
    fields: {
      subject: validation.input.subject,
      message: validation.input.body,
    },
  });

  if (moderation.decision === "block") {
    await recordModerationLog(c.env.DB, moderation);
    return c.html(
      <ContactPage
        viewer={viewer}
        activeCity={activeCity}
        cities={cities}
        values={validation.input}
        formError={moderation.userMessage ??
          "We couldn't send this message right now. Please revise your message and try again."}
      />,
      422,
    );
  }

  const email = buildContactEmail({
    input: validation.input,
    viewer,
    isPreview: c.env.APP_ENV === "preview",
  });

  try {
    await sendContactEmail(c.env, c.req.url, email);
  } catch (err) {
    console.error("Failed to send contact email", err);
    return c.html(
      <ContactPage
        viewer={viewer}
        activeCity={activeCity}
        cities={cities}
        values={validation.input}
        formError="We couldn't send your message right now. Please try again in a minute."
      />,
      500,
    );
  }

  try {
    await recordFormSubmission(c.env.DB, ipHash);
  } catch (err) {
    console.error("Failed to record contact rate limit", err);
  }

  await recordModerationLog(c.env.DB, moderation);

  return c.redirect("/contact?sent=1", 303);
});
