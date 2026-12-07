import { Hono } from "hono";
import { createAuth } from "../auth/auth.ts";
import { getViewer, safeNext, signInPath } from "../auth/session.ts";
import { Layout } from "../components/Layout.tsx";
import { recordModerationLog } from "../db/moderation.ts";
import { getActiveCity, getCities } from "../lib/city-context.ts";
import { moderateContent } from "../lib/moderation.ts";
import type { AppEnv } from "../types.ts";

export const authRoutes = new Hono<AppEnv>();

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function field(value: FormDataEntryValue | null): string {
  return String(value ?? "").trim();
}

authRoutes.get("/sign-in", (c) => {
  const viewer = getViewer(c);
  if (viewer) return c.redirect("/account");

  const next = safeNext(c.req.query("next"));
  const error = c.req.query("error");

  return c.html(
    <Layout title="Sign in" viewer={viewer} currentPath={c.req.path}>
      <div class="mx-auto max-w-md rounded-xl border border-neutral-200 bg-white p-6 shadow-sm">
        <h1 class="text-2xl font-bold">Sign in to Ballin Boba</h1>
        <p class="mt-1 text-sm text-neutral-600">
          Passwordless email magic link — no password to remember.
        </p>

        {error && (
          <p class="mt-4 rounded border border-rose-300 bg-rose-50 p-3 text-sm text-rose-900">
            {error}
          </p>
        )}

        <form method="post" action="/sign-in" class="mt-6 space-y-4">
          <input type="hidden" name="next" value={next} />
          <div>
            <label for="email" class="block text-sm font-medium">Email</label>
            <input
              id="email"
              name="email"
              type="email"
              required
              autocomplete="email"
              placeholder="you@example.com"
              class="mt-1 w-full rounded border border-neutral-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label for="name" class="block text-sm font-medium">
              Display name <span class="font-normal text-neutral-500">(optional)</span>
            </label>
            <input
              id="name"
              name="name"
              type="text"
              maxlength={60}
              autocomplete="nickname"
              placeholder="e.g. BobaFan42"
              class="mt-1 w-full rounded border border-neutral-300 px-3 py-2 text-sm"
            />
            <p class="mt-1 text-xs text-neutral-500">
              Shown next to your reviews. You can change it anytime on your account page.
            </p>
          </div>
          <button
            type="submit"
            class="w-full rounded bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-700"
          >
            Send sign-in link
          </button>
          <p class="text-center text-xs text-neutral-500">
            By signing in, you agree to our{" "}
            <a href="/terms" class="underline hover:text-neutral-900">Terms of Use</a>{" "}
            and acknowledge our{" "}
            <a href="/privacy" class="underline hover:text-neutral-900">Privacy Policy</a>.
          </p>
        </form>
      </div>
    </Layout>,
  );
});

authRoutes.post("/sign-in", async (c) => {
  const form = await c.req.formData();
  const email = field(form.get("email"));
  const name = field(form.get("name"));
  const next = safeNext(field(form.get("next")));

  if (!EMAIL_RE.test(email)) {
    return c.redirect(
      signInPath(next) + `&error=${encodeURIComponent("Please enter a valid email address.")}`,
    );
  }

  const trimmedName = name.slice(0, 60);
  const nameModeration = trimmedName
    ? await moderateContent(c.env, {
      contentType: "user_profile",
      action: "create",
      userId: null,
      fields: {
        displayName: trimmedName,
      },
    })
    : null;

  if (nameModeration?.decision === "block") {
    await recordModerationLog(c.env.DB, nameModeration);
    return c.redirect(
      signInPath(next) +
        `&error=${
          encodeURIComponent(
            nameModeration.userMessage ??
              "We couldn't use that display name right now. Please choose another name and try again.",
          )
        }`,
    );
  }

  try {
    const auth = createAuth(c.env, c.req.url);
    await auth.api.signInMagicLink({
      body: {
        email,
        ...(trimmedName ? { name: trimmedName } : {}),
        callbackURL: next,
        errorCallbackURL: `/sign-in?error=${
          encodeURIComponent("That sign-in link expired or was already used. Request a fresh one.")
        }`,
      },
      headers: c.req.raw.headers,
    });
  } catch (err) {
    console.error("Failed to send magic link", err);
    return c.redirect(
      signInPath(next) +
        `&error=${encodeURIComponent("We couldn't send that email right now. Try again in a minute.")}`,
    );
  }

  if (nameModeration) {
    await recordModerationLog(c.env.DB, nameModeration);
  }

  return c.redirect(`/sign-in/check-email?email=${encodeURIComponent(email)}`);
});

authRoutes.get("/sign-in/check-email", (c) => {
  const email = c.req.query("email") ?? "";
  return c.html(
    <Layout title="Check your email" viewer={getViewer(c)} currentPath={c.req.path}>
      <div class="mx-auto max-w-md rounded-xl border border-neutral-200 bg-white p-6 shadow-sm">
        <h1 class="text-2xl font-bold">Check your email</h1>
        <p class="mt-2 text-sm text-neutral-700">
          We sent a sign-in link{email ? ` to ${email}` : ""}. Click it within 10 minutes to finish
          signing in.
        </p>
        <p class="mt-4 text-xs text-neutral-500">
          Developing locally? Look in your terminal running <code>npm run dev</code> for the direct
          magic link URL.
        </p>
        <p class="mt-4 text-sm text-neutral-600">
          <a href="/sign-in" class="underline hover:text-neutral-900">Send another link</a>
        </p>
      </div>
    </Layout>,
  );
});

authRoutes.post("/sign-out", async (c) => {
  const auth = createAuth(c.env, c.req.url);
  const response = await auth.api.signOut({
    headers: c.req.raw.headers,
    returnHeaders: true,
  });

  const headers = new Headers();
  for (const cookie of response.headers.getSetCookie()) {
    headers.append("set-cookie", cookie);
  }
  headers.set("location", "/");
  return new Response(null, { status: 303, headers });
});

authRoutes.get("/account", (c) => {
  const viewer = getViewer(c);
  if (!viewer) return c.redirect(signInPath("/account"));

  const saved = c.req.query("saved");
  const error = c.req.query("error");

  return c.html(
    <Layout
      title="Account"
      viewer={viewer}
      currentPath="/account"
      activeCity={getActiveCity(c)}
      cities={getCities(c)}
    >
      <div class="mx-auto max-w-md rounded-xl border border-neutral-200 bg-white p-6 shadow-sm">
        <h1 class="text-2xl font-bold">Account</h1>

        {saved && (
          <p class="mt-4 rounded border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900">
            Display name updated.
          </p>
        )}
        {error && (
          <p class="mt-4 rounded border border-rose-300 bg-rose-50 p-3 text-sm text-rose-900">
            {error}
          </p>
        )}

        <div class="mt-4 text-sm text-neutral-600">
          <p class="text-xs font-semibold uppercase tracking-wide text-neutral-400">Email</p>
          <p class="mt-0.5 font-medium text-neutral-900">{viewer.email}</p>
        </div>

        <form method="post" action="/account" class="mt-6 space-y-4">
          <div>
            <label for="name" class="block text-sm font-medium">Display name</label>
            <input
              id="name"
              name="name"
              type="text"
              maxlength={60}
              value={viewer.name ?? ""}
              placeholder="e.g. BobaFan42"
              class="mt-1 w-full rounded border border-neutral-300 px-3 py-2 text-sm"
            />
            <p class="mt-1 text-xs text-neutral-500">
              Leave blank to appear as “Anonymous” on your reviews.
            </p>
          </div>
          <button
            type="submit"
            class="rounded bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-700"
          >
            Save changes
          </button>
        </form>

        {viewer.isAdmin && (
          <div class="mt-6 border-t border-neutral-200 pt-4 text-xs">
            <p class="font-semibold uppercase tracking-wide text-neutral-400">Admin</p>
            <p class="mt-1.5">
              <a
                href="/admin/moderation"
                class="font-medium text-emerald-800 underline hover:text-emerald-950"
              >
                Content Moderation Console →
              </a>
            </p>
          </div>
        )}
      </div>
    </Layout>,
  );
});

authRoutes.post("/account", async (c) => {
  const viewer = getViewer(c);
  if (!viewer) return c.redirect(signInPath("/account"));

  const form = await c.req.formData();
  const name = field(form.get("name"));
  if (name.length > 60) {
    return c.redirect(`/account?error=${encodeURIComponent("Display name must be 60 characters or fewer.")}`);
  }

  const moderation = await moderateContent(c.env, {
    contentType: "user_profile",
    action: "update",
    userId: viewer.id,
    fields: {
      displayName: name,
    },
  });

  if (moderation.decision === "block") {
    await recordModerationLog(c.env.DB, moderation);
    return c.redirect(
      `/account?error=${
        encodeURIComponent(
          moderation.userMessage ??
            "We couldn't save your display name right now. Please choose another name and try again.",
        )
      }`,
    );
  }

  const auth = createAuth(c.env, c.req.url);
  const res = await auth.api.updateUser({
    body: { name },
    headers: c.req.raw.headers,
    returnHeaders: true,
  });

  await recordModerationLog(c.env.DB, moderation);

  const headers = new Headers();
  for (const cookie of res.headers.getSetCookie()) {
    headers.append("set-cookie", cookie);
  }
  headers.set("location", "/account?saved=1");
  return new Response(null, { status: 303, headers });
});
