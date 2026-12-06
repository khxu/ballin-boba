/**
 * Adds or updates every boba shop and drink in `src/db/catalog.ts`.
 *
 * Run after editing the catalog (`npm run db:sync-catalog` for local D1,
 * `npm run db:sync-catalog:remote` for production). Never deletes anything.
 */

import { buildCatalogStatements } from "../src/db/catalog.ts";
import { execD1Batch, parseTargetFlag } from "./d1-exec.ts";

const target = parseTargetFlag(process.argv.slice(2));
const { statements, shops, drinks } = buildCatalogStatements();
execD1Batch(statements, target);
console.log(`Catalog synced (${target}): ${shops} shops, ${drinks} drinks.`);
