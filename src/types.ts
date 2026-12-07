import type { Viewer } from "./auth/session.ts";
import type { CityWithStats } from "./db/cities.ts";

export interface EmailSendPayload {
  to: string | { email: string; name?: string } | Array<string | { email: string; name?: string }>;
  from: string | { email: string; name?: string };
  replyTo?: string | { email: string; name?: string };
  subject: string;
  text?: string;
  html?: string;
}

export interface EmailServiceBinding {
  send(message: EmailSendPayload): Promise<unknown>;
}

export interface Env {
  DB: D1Database;
  PHOTOS: R2Bucket;
  AI?: Ai;
  EMAIL?: EmailServiceBinding;
  BETTER_AUTH_SECRET: string;
  EMAIL_FROM?: string;
  CONTACT_EMAIL?: string;
  DMCA_EMAIL?: string;
  ADMIN_EMAILS?: string;
  MODERATION_MODE?: string;
  APP_URL?: string;
  APP_ENV?: string;
}

export type AppEnv = {
  Bindings: Env;
  Variables: {
    viewer: Viewer | null;
    activeCity: CityWithStats | null;
    cities: CityWithStats[];
  };
};
