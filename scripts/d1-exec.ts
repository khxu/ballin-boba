import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { SqlStatement } from "../src/db/catalog.ts";

export function resolveCfBin(): string {
  const localBin = resolve(process.cwd(), "node_modules/.bin/cf");
  return existsSync(localBin) ? localBin : "cf";
}

export type D1Target = "local" | "preview" | "remote";

export function parseTargetFlag(argv: string[]): D1Target {
  const hasPreview = argv.includes("--preview");
  const hasRemote = argv.includes("--remote");
  if (hasPreview && hasRemote) {
    throw new Error("Cannot pass both --preview and --remote.");
  }
  if (hasPreview) return "preview";
  if (hasRemote) return "remote";
  return "local";
}

/** Reads the D1 database ID from env or `cloudflare.config.ts`. */
export function resolveDatabaseId(target: D1Target = "remote"): string {
  if (process.env.D1_DATABASE_ID) return process.env.D1_DATABASE_ID;

  const configPath = resolve(process.cwd(), "cloudflare.config.ts");
  const configText = readFileSync(configPath, "utf8");
  const key = target === "preview" ? "preview" : "production";
  const blockMatch = configText.match(/D1_DATABASE_IDS\s*=\s*\{([\s\S]*?)\}/);
  const idMatch = blockMatch?.[1].match(new RegExp(`${key}:\\s*["']([^"']+)["']`));
  if (!idMatch?.[1] || idMatch[1].startsWith("<")) {
    throw new Error(
      `Could not find ${key} D1 database id in cloudflare.config.ts. Provision D1 and set D1_DATABASE_IDS.${key}.`,
    );
  }
  return idMatch[1];
}

function sqlLiteral(value: string | number | null): string {
  if (value === null) return "NULL";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error(`Invalid numeric SQL parameter: ${value}`);
    return String(value);
  }
  return `'${value.replaceAll("'", "''")}'`;
}

/**
 * Inlines positional `?` parameters as escaped SQLite literals so the payload
 * works identically with both remote D1 and `cf d1 raw --local`.
 */
function renderStatement(stmt: SqlStatement): { sql: string } {
  let idx = 0;
  const sql = stmt.sql.replace(/\?/g, () => {
    if (idx >= stmt.params.length) {
      throw new Error(`Missing SQL parameter at index ${idx}`);
    }
    return sqlLiteral(stmt.params[idx++]);
  });
  if (idx !== stmt.params.length) {
    throw new Error(`Unused SQL parameters: expected ${idx}, received ${stmt.params.length}`);
  }
  return { sql };
}

export function execD1Batch(statements: SqlStatement[], target: D1Target): void {
  const databaseId = resolveDatabaseId(target);
  const dir = mkdtempSync(join(tmpdir(), "ballin-boba-d1-"));
  const batchFile = join(dir, "batch.json");

  try {
    writeFileSync(batchFile, JSON.stringify(statements.map(renderStatement), null, 2));
    const args = ["d1", "raw", databaseId, "--batch", `@${batchFile}`];
    if (target === "local") args.push("--local");

    execFileSync(resolveCfBin(), args, { stdio: "inherit" });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
