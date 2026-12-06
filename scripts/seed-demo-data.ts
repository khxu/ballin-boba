/**
 * Loads the demo drinkers and multi-build reviews from `src/db/seed-demo.ts`,
 * then rebuilds the per-build histograms.
 *
 * Run `npm run db:clear-demo` (or `:remote`) before going live.
 */

import { buildSeedDemoStatements } from "../src/db/seed-demo.ts";
import { execD1Batch, parseTargetFlag } from "./d1-exec.ts";

const target = parseTargetFlag(process.argv.slice(2));
const { statements, users, reviews } = buildSeedDemoStatements();
execD1Batch(statements, target);
console.log(`Demo data seeded (${target}): ${users} drinkers, ${reviews} reviews.`);
