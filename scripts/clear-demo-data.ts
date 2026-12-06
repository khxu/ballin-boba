/**
 * Removes every demo drinker and review, then rebuilds the histograms.
 */

import { buildClearDemoStatements } from "../src/db/seed-demo.ts";
import { execD1Batch, parseTargetFlag } from "./d1-exec.ts";

const target = parseTargetFlag(process.argv.slice(2));
const statements = buildClearDemoStatements();
execD1Batch(statements, target);
console.log(`Demo data cleared (${target}) and histograms refreshed.`);
