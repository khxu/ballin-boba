import { betterAuth } from "better-auth";
import { magicLink } from "better-auth/plugins";
import type { Env } from "../types.ts";

function isLocalUrl(rawUrl: string): boolean {
  try {
    const { hostname } = new URL(rawUrl);
    return hostname === "localhost" || hostname === "127.0.0.1";
  } catch {
    return false;
  }
}

function allowedHostsFor(env: Env): string[] {
  const hosts = ["*.workers.dev", "localhost:*", "127.0.0.1:*"];
  if (env.APP_URL) {
    try {
      hosts.unshift(new URL(env.APP_URL).host);
    } catch {
      // Ignore malformed APP_URL and fall back to default hosts.
    }
  }
  return hosts;
}

/**
 * Creates a request-scoped Better Auth instance bound to Cloudflare D1 and
 * Cloudflare Email Service (`env.EMAIL`).
 */
export function createAuth(env: Env, requestUrl?: string) {
  const origin = requestUrl ? new URL(requestUrl).origin : undefined;
  const fallback = env.APP_URL || origin || "http://localhost:5173";

  const secret = env.BETTER_AUTH_SECRET;
  if (!secret) {
    console.warn(
      "BETTER_AUTH_SECRET is not set. Set it in .dev.vars for local dev and as a Worker secret for production.",
    );
  }

  return betterAuth({
    baseURL: {
      allowedHosts: allowedHostsFor(env),
      protocol: "auto",
      fallback,
    },
    secret: secret || "ballin-boba-local-dev-secret-change-me",
    database: env.DB,
    emailAndPassword: { enabled: false },
    advanced: {
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip", "x-forwarded-for"] },
    },
    session: {
      cookieCache: { enabled: true, maxAge: 5 * 60 },
    },
    plugins: [
      magicLink({
        expiresIn: 60 * 10,
        sendMagicLink: async ({ email, url }) => {
          const subject = "Sign in to Ballin Boba";
          const text = `Click this link to sign in to Ballin Boba:\n\n${url}\n\nThis link expires in 10 minutes.`;
          const html =
            `<p>Click below to sign in to <strong>Ballin Boba</strong>:</p>` +
            `<p><a href="${url}">${url}</a></p>` +
            `<p style="color:#666;font-size:12px">This sign-in link expires in 10 minutes. If you didn't request it, you can ignore this email.</p>`;

          if (isLocalUrl(url)) {
            console.log(`\n[Ballin Boba magic link] To: ${email}\n${url}\n`);
          }

          if (env.EMAIL && env.EMAIL_FROM) {
            await env.EMAIL.send({
              to: email,
              from: { email: env.EMAIL_FROM, name: "Ballin Boba" },
              subject,
              text,
              html,
            });
            return;
          }

          if (isLocalUrl(url)) return;

          throw new Error(
            "EMAIL_FROM is not configured. Onboard ballinboba.com in Cloudflare Email Sending and set EMAIL_FROM.",
          );
        },
      }),
    ],
  });
}
