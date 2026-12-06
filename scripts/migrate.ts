import { execFileSync } from "node:child_process";
import { parseTargetFlag, resolveCfBin, resolveDatabaseId } from "./d1-exec.ts";

const target = parseTargetFlag(process.argv.slice(2));
const databaseId = resolveDatabaseId(target);
const args = ["d1", "migrations", "apply", databaseId];
if (target === "local") args.push("--local");

execFileSync(resolveCfBin(), args, { stdio: ["ignore", "inherit", "inherit"] });
