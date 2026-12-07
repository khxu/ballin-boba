import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.tsx" with { type: "cf-worker" };

const D1_DATABASE_IDS = {
  production: "77401394-975c-4eed-bc8b-d6a3781b740b",
  preview: "c61a5eff-cd01-43f4-b2f8-59e73f287757",
} as const;

export default defineConfig(({ isPreview }) => ({
  worker: {
    name: "ballin-boba",
    entrypoint,
    compatibilityDate: "2026-11-01",
    compatibilityFlags: ["nodejs_compat"],
    previewUrls: true,
    ...(isPreview ? {} : { domains: ["ballinboba.com", "www.ballinboba.com"] }),
    env: {
      DB: isPreview
        ? bindings.d1({
          name: "ballin-boba-db-preview",
          id: D1_DATABASE_IDS.preview,
        })
        : bindings.d1({
          name: "ballin-boba-db",
          id: D1_DATABASE_IDS.production,
        }),
      PHOTOS: bindings.r2({
        name: isPreview ? "ballin-boba-photos-preview" : "ballin-boba-photos",
      }),
      AI: bindings.ai(),
      EMAIL: bindings.sendEmail({
        allowedSenderAddresses: ["noreply@ballinboba.com"],
      }),
      BETTER_AUTH_SECRET: bindings.secret(),
      EMAIL_FROM: bindings.text("noreply@ballinboba.com"),
      CONTACT_EMAIL: bindings.text("kevin.hanjie.xu@gmail.com"),
      ADMIN_EMAILS: bindings.text("kevin.hanjie.xu@gmail.com,ivana.he.lili@gmail.com"),
      MODERATION_MODE: bindings.text("enforce"),
      APP_ENV: bindings.text(isPreview ? "preview" : "production"),
      ...(isPreview ? {} : { APP_URL: bindings.text("https://ballinboba.com") }),
    },
  },
}));
