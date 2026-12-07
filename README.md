# Ballin Boba

**Ballin Boba** ([ballinboba.com](https://ballinboba.com)) is a server-rendered web app for discovering, rating, and reviewing boba drinks across shops and cities — starting in San Francisco.

Every cup is scored across **9 focused dimensions** and strictly **segregated by exact drink order** (**sweetness %**, **milk type**, and **toppings**), so ratings and charts always compare apples to apples.

## Core Loop

- **9-dimension rating system** (1–10 scale across 4 color-coded families):
  - **Tea & Base**: Tea / Base Flavor, Sweetness Balance
  - **Body & Balance**: Creaminess / Mouthfeel, Flavor Harmony
  - **Boba & Toppings** *(optional / N/A)*: Boba Texture (QQ), Boba Flavor, Topping Ratio & Quality
  - **Value & Overall**: Value for Price, Overall Rating
- **Drink order segregation**: Every review requires a **sweetness %** (`0%`, `25%`, `30%`, `50%`, `70%`, `75%`, `100%`), **milk type** (when applicable, or `No milk / N/A`), and **toppings** (order-independent sorted set). Score profiles, cross-shop comparisons, review lists, and same-day duplicate checks are scoped strictly per `(drink, sweetness %, milk type, toppings)` order.
- **Review photos in Cloudflare R2**: Attach up to 4 JPEG/PNG/WebP photos (max 5 MB each), displayed in a zero-JS scroll-snap carousel.
- **Passwordless auth**: Magic-link email sign-in via Better Auth + Cloudflare Email Service (`noreply@ballinboba.com`).
- **One-step shop & drink creation**: Add a shop (or pick an existing one), add a drink, and score its first drink order at `/shops/new`.

## Local Development

```bash
npm install
cp .dev.vars.example .dev.vars   # set a random BETTER_AUTH_SECRET
npm run db:migrate:local
npm run db:sync-catalog
npm run db:seed-demo             # optional: load demo drinkers & multi-order reviews
npm run dev
```

In local development, magic-link URLs are printed directly to your terminal running `npm run dev`.

## Production & CI/CD Setup (`ballinboba.com`)

Cloudflare D1 (`ballin-boba-db`, `ballin-boba-db-preview`), R2 (`ballin-boba-photos`, `ballin-boba-photos-preview`), and Email Sending (`ballinboba.com`) are configured in `cloudflare.config.ts`.

### First-time production deploy (sets `BETTER_AUTH_SECRET`)
```bash
openssl rand -hex 32
# Put BETTER_AUTH_SECRET=<hex> in .env.production (gitignored)
npm run db:migrate:remote
npm run db:sync-catalog:remote
npx cf deploy --secrets-file .env.production
```

### Automatic CI/CD (GitHub Actions)
- **PR Previews (`.github/workflows/preview.yml`)**: Runs typecheck + dry-run, applies migrations/catalog to `ballin-boba-db-preview`, deploys preview `pr-<number>`, comments the Preview URL on the PR, and deletes it on PR close.
- **Production Deploys (`.github/workflows/deploy.yml`)**: On pushes to `main` (or manual dispatch), builds `.cloudflare/output/v1`, runs a dry-run, applies production D1 migrations + catalog sync, deploys the exact prebuilt bundle, and probes `https://ballinboba.com`.

Configure two GitHub Actions Environments (*Settings → Environments*):
1. **`preview`**: `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` (Account-owned token: Specified Worker `ballin-boba` → Editor, Account → D1 → Edit). Also set a separate `BETTER_AUTH_SECRET` in *Cloudflare Dashboard → Workers & Pages → `ballin-boba` → Settings → Variables and secrets → Previews Base*.
2. **`production`** (recommended: Required reviewers + restrict to `main`): `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` (Account-owned token: Workers → Editor, Zone `ballinboba.com` → Workers Routes → Write, Account → D1 → Edit).
