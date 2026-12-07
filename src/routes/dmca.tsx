import { Hono } from "hono";
import { getViewer, type Viewer } from "../auth/session.ts";
import { Layout } from "../components/Layout.tsx";
import type { CityWithStats } from "../db/cities.ts";
import { getActiveCity, getCities } from "../lib/city-context.ts";
import {
  buildDmcaEmail,
  DMCA_ACCURACY_PERJURY_STATEMENT,
  DMCA_GOOD_FAITH_STATEMENT,
  DMCA_RATE_LIMIT_NAMESPACE,
  type DmcaFieldErrors,
  type DmcaFormInput,
  MAX_DMCA_ADDRESS_LENGTH,
  MAX_DMCA_EMAIL_LENGTH,
  MAX_DMCA_NAME_LENGTH,
  MAX_DMCA_ORG_LENGTH,
  MAX_DMCA_PHONE_LENGTH,
  MAX_DMCA_SIGNATURE_LENGTH,
  MAX_DMCA_TEXT_LENGTH,
  sendDmcaEmail,
  validateDmcaForm,
} from "../lib/dmca.ts";
import {
  checkFormRateLimit,
  extractClientIp,
  hashClientIp,
  recordFormSubmission,
} from "../lib/site-email.ts";
import type { AppEnv } from "../types.ts";

export const dmcaRoutes = new Hono<AppEnv>();

const EMPTY_INPUT: DmcaFormInput = {
  fullName: "",
  organization: "",
  email: "",
  phone: "",
  mailingAddress: "",
  copyrightedWork: "",
  infringingUrls: "",
  infringingDescription: "",
  goodFaithBelief: false,
  accuracyPerjury: false,
  signature: "",
};

function DmcaPage(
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
    values?: DmcaFormInput;
    errors?: DmcaFieldErrors;
    formError?: string;
    sent?: boolean;
  },
) {
  const errorCount = Object.keys(errors).length;

  return (
    <Layout
      title="DMCA Takedown Notice"
      viewer={viewer}
      currentPath="/dmca"
      activeCity={activeCity}
      cities={cities}
    >
      <div class="mx-auto max-w-2xl">
        <h1 class="text-2xl font-bold tracking-tight">DMCA Takedown Notice</h1>
        <p class="mt-2 text-sm text-neutral-600">
          If you are a copyright owner (or authorized to act on one's behalf) and believe that
          content on Ballin Boba infringes your copyright, submit a written notification below
          pursuant to 17 U.S.C. § 512(c)(3). See our{" "}
          <a href="/terms#section-9" class="underline hover:text-neutral-900">
            Copyright Policy
          </a>{" "}
          for full details.
        </p>

        <div class="mt-4 rounded-lg border border-neutral-200 bg-neutral-50 p-4 text-xs leading-relaxed text-neutral-700">
          <strong class="font-semibold text-neutral-900">Important notice (17 U.S.C. § 512(f)):</strong>{" "}
          Any person who knowingly materially misrepresents that material or activity is infringing
          may be subject to liability for damages, including costs and attorneys' fees, incurred in
          connection with the written notification and allegation of copyright infringement.
        </div>

        {sent && (
          <div class="mt-5 rounded-lg border border-emerald-300 bg-emerald-50 p-4 text-sm text-emerald-900">
            <p class="font-medium">Your DMCA takedown notice has been submitted.</p>
            <p class="mt-1">
              We have received your notice and will review it promptly.{" "}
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
            <p class="mt-0.5">Your form entries are still below — nothing was lost.</p>
          </div>
        )}

        <form
          method="post"
          action="/dmca"
          class="mt-6 space-y-6 rounded-xl border border-neutral-200 bg-white p-6 shadow-sm"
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

          <fieldset aria-labelledby="dmca-contact-heading" class="min-w-0 space-y-4">
            <h2 id="dmca-contact-heading" class="text-base font-semibold text-neutral-900">
              1. Your contact information
            </h2>

            <div class="grid gap-4 sm:grid-cols-2">
              <div>
                <label for="fullName" class="block text-sm font-medium text-neutral-800">
                  Full legal name
                </label>
                <input
                  id="fullName"
                  name="fullName"
                  type="text"
                  required
                  maxlength={MAX_DMCA_NAME_LENGTH}
                  autocomplete="name"
                  placeholder="Jane Doe"
                  value={values.fullName}
                  class="mt-1 w-full rounded border border-neutral-300 bg-white px-3 py-2 text-sm"
                />
                {errors.fullName && (
                  <p class="mt-1 text-xs text-rose-700">{errors.fullName}</p>
                )}
              </div>

              <div>
                <label for="organization" class="block text-sm font-medium text-neutral-800">
                  Organization <span class="font-normal text-neutral-500">(optional)</span>
                </label>
                <input
                  id="organization"
                  name="organization"
                  type="text"
                  maxlength={MAX_DMCA_ORG_LENGTH}
                  autocomplete="organization"
                  placeholder="Company or rights holder, if applicable"
                  value={values.organization}
                  class="mt-1 w-full rounded border border-neutral-300 bg-white px-3 py-2 text-sm"
                />
                {errors.organization && (
                  <p class="mt-1 text-xs text-rose-700">{errors.organization}</p>
                )}
              </div>
            </div>

            <div class="grid gap-4 sm:grid-cols-2">
              <div>
                <label for="email" class="block text-sm font-medium text-neutral-800">
                  Email address
                </label>
                <input
                  id="email"
                  name="email"
                  type="email"
                  required
                  maxlength={MAX_DMCA_EMAIL_LENGTH}
                  autocomplete="email"
                  placeholder="you@example.com"
                  value={values.email}
                  class="mt-1 w-full rounded border border-neutral-300 bg-white px-3 py-2 text-sm"
                />
                {errors.email && (
                  <p class="mt-1 text-xs text-rose-700">{errors.email}</p>
                )}
              </div>

              <div>
                <label for="phone" class="block text-sm font-medium text-neutral-800">
                  Telephone number
                </label>
                <input
                  id="phone"
                  name="phone"
                  type="tel"
                  required
                  maxlength={MAX_DMCA_PHONE_LENGTH}
                  autocomplete="tel"
                  placeholder="+1 (555) 123-4567"
                  value={values.phone}
                  class="mt-1 w-full rounded border border-neutral-300 bg-white px-3 py-2 text-sm"
                />
                {errors.phone && (
                  <p class="mt-1 text-xs text-rose-700">{errors.phone}</p>
                )}
              </div>
            </div>

            <div>
              <label for="mailingAddress" class="block text-sm font-medium text-neutral-800">
                Mailing address
              </label>
              <textarea
                id="mailingAddress"
                name="mailingAddress"
                rows={3}
                required
                maxlength={MAX_DMCA_ADDRESS_LENGTH}
                autocomplete="street-address"
                placeholder="Street address, city, state/province, postal code, country"
                class="mt-1 w-full rounded border border-neutral-300 bg-white px-3 py-2 text-sm"
              >
                {values.mailingAddress}
              </textarea>
              {errors.mailingAddress && (
                <p class="mt-1 text-xs text-rose-700">{errors.mailingAddress}</p>
              )}
            </div>
          </fieldset>

          <fieldset
            aria-labelledby="dmca-work-heading"
            class="min-w-0 space-y-4 border-t border-neutral-100 pt-5"
          >
            <h2 id="dmca-work-heading" class="text-base font-semibold text-neutral-900">
              2. Copyrighted work &amp; allegedly infringing material
            </h2>

            <div>
              <label for="copyrightedWork" class="block text-sm font-medium text-neutral-800">
                Identification of the copyrighted work(s) claimed to be infringed
              </label>
              <textarea
                id="copyrightedWork"
                name="copyrightedWork"
                rows={4}
                required
                maxlength={MAX_DMCA_TEXT_LENGTH}
                placeholder="Describe the copyrighted work(s) (and include URLs to the original work, if available)..."
                class="mt-1 w-full rounded border border-neutral-300 bg-white px-3 py-2 text-sm"
              >
                {values.copyrightedWork}
              </textarea>
              {errors.copyrightedWork && (
                <p class="mt-1 text-xs text-rose-700">{errors.copyrightedWork}</p>
              )}
            </div>

            <div>
              <label for="infringingUrls" class="block text-sm font-medium text-neutral-800">
                Location / URL(s) of the allegedly infringing material on Ballin Boba
              </label>
              <textarea
                id="infringingUrls"
                name="infringingUrls"
                rows={4}
                required
                maxlength={MAX_DMCA_TEXT_LENGTH}
                placeholder="https://ballinboba.com/..."
                class="mt-1 w-full rounded border border-neutral-300 bg-white px-3 py-2 text-sm"
              >
                {values.infringingUrls}
              </textarea>
              <p class="mt-1 text-xs text-neutral-500">
                Include the exact URL(s) (one per line) or sufficient information to locate the
                material on our site.
              </p>
              {errors.infringingUrls && (
                <p class="mt-1 text-xs text-rose-700">{errors.infringingUrls}</p>
              )}
            </div>

            <div>
              <label
                for="infringingDescription"
                class="block text-sm font-medium text-neutral-800"
              >
                Description of the material you request be removed
              </label>
              <textarea
                id="infringingDescription"
                name="infringingDescription"
                rows={4}
                required
                maxlength={MAX_DMCA_TEXT_LENGTH}
                placeholder="Specify the photo, review, shop or drink listing, or other content you claim is infringing..."
                class="mt-1 w-full rounded border border-neutral-300 bg-white px-3 py-2 text-sm"
              >
                {values.infringingDescription}
              </textarea>
              {errors.infringingDescription && (
                <p class="mt-1 text-xs text-rose-700">{errors.infringingDescription}</p>
              )}
            </div>
          </fieldset>

          <fieldset
            aria-labelledby="dmca-statements-heading"
            class="min-w-0 space-y-4 border-t border-neutral-100 pt-5"
          >
            <h2 id="dmca-statements-heading" class="text-base font-semibold text-neutral-900">
              3. Required statements &amp; electronic signature
            </h2>

            <div>
              <label class="flex items-start gap-2.5 text-sm text-neutral-800">
                <input
                  id="goodFaithBelief"
                  name="goodFaithBelief"
                  type="checkbox"
                  value="1"
                  required
                  checked={values.goodFaithBelief}
                  class="mt-0.5 h-4 w-4 shrink-0 rounded border-neutral-300"
                />
                <span>{DMCA_GOOD_FAITH_STATEMENT}</span>
              </label>
              {errors.goodFaithBelief && (
                <p class="mt-1 pl-6 text-xs text-rose-700">{errors.goodFaithBelief}</p>
              )}
            </div>

            <div>
              <label class="flex items-start gap-2.5 text-sm text-neutral-800">
                <input
                  id="accuracyPerjury"
                  name="accuracyPerjury"
                  type="checkbox"
                  value="1"
                  required
                  checked={values.accuracyPerjury}
                  class="mt-0.5 h-4 w-4 shrink-0 rounded border-neutral-300"
                />
                <span>{DMCA_ACCURACY_PERJURY_STATEMENT}</span>
              </label>
              {errors.accuracyPerjury && (
                <p class="mt-1 pl-6 text-xs text-rose-700">{errors.accuracyPerjury}</p>
              )}
            </div>

            <div>
              <label for="signature" class="block text-sm font-medium text-neutral-800">
                Electronic signature
              </label>
              <input
                id="signature"
                name="signature"
                type="text"
                required
                maxlength={MAX_DMCA_SIGNATURE_LENGTH}
                placeholder="Type your full legal name"
                value={values.signature}
                class="mt-1 w-full rounded border border-neutral-300 bg-white px-3 py-2 text-sm"
              />
              <p class="mt-1 text-xs text-neutral-500">
                Typing your full legal name serves as your electronic signature under 17 U.S.C. §
                512(c)(3)(A)(i).
              </p>
              {errors.signature && (
                <p class="mt-1 text-xs text-rose-700">{errors.signature}</p>
              )}
            </div>
          </fieldset>

          <div class="pt-1">
            <button
              type="submit"
              class="rounded bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-700"
            >
              Submit DMCA notice
            </button>
          </div>
        </form>
      </div>
    </Layout>
  );
}

dmcaRoutes.get("/dmca", (c) => {
  const viewer = getViewer(c);
  const initialValues: DmcaFormInput = {
    ...EMPTY_INPUT,
    email: viewer?.email ?? "",
  };

  return c.html(
    <DmcaPage
      viewer={viewer}
      activeCity={getActiveCity(c)}
      cities={getCities(c)}
      values={initialValues}
      sent={c.req.query("sent") === "1"}
    />,
  );
});

dmcaRoutes.post("/dmca", async (c) => {
  const viewer = getViewer(c);
  const activeCity = getActiveCity(c);
  const cities = getCities(c);

  const form = await c.req.formData();
  const validation = validateDmcaForm(form);

  if (validation.isSpam) {
    return c.redirect("/dmca?sent=1", 303);
  }

  if (!validation.ok) {
    return c.html(
      <DmcaPage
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
    DMCA_RATE_LIMIT_NAMESPACE,
  );

  try {
    const rateLimit = await checkFormRateLimit(c.env.DB, ipHash);
    if (!rateLimit.allowed) {
      return c.html(
        <DmcaPage
          viewer={viewer}
          activeCity={activeCity}
          cities={cities}
          values={validation.input}
          formError="You've submitted several notices recently. Please wait a little while before submitting another."
        />,
        429,
      );
    }
  } catch (err) {
    console.error("Failed to check DMCA rate limit", err);
  }

  const email = buildDmcaEmail({
    input: validation.input,
    viewer,
    isPreview: c.env.APP_ENV === "preview",
  });

  try {
    await sendDmcaEmail(c.env, c.req.url, email);
  } catch (err) {
    console.error("Failed to send DMCA email", err);
    return c.html(
      <DmcaPage
        viewer={viewer}
        activeCity={activeCity}
        cities={cities}
        values={validation.input}
        formError="We couldn't submit your DMCA notice right now. Please try again in a minute."
      />,
      500,
    );
  }

  try {
    await recordFormSubmission(c.env.DB, ipHash);
  } catch (err) {
    console.error("Failed to record DMCA rate limit", err);
  }

  return c.redirect("/dmca?sent=1", 303);
});
