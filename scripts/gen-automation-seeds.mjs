#!/usr/bin/env node
/**
 * Regenerates the seeded automation flows inside
 * supabase/migrations/20261214000001_admin_platform.sql from
 * src/lib/ops/automations/seeds.ts (the source of truth). Rewrites the block
 * between "do $seed$" and "end $seed$;". tests/unit/ops-automations.test.ts
 * fails if the two drift.
 *
 *   node scripts/gen-automation-seeds.mjs
 *
 * Needs a Node version that can import TypeScript (type stripping, Node 23.6+).
 */
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const MIGRATION = path.join(ROOT, "supabase/migrations/20261214000001_admin_platform.sql");
const { SEED_FLOWS } = await import(pathToFileURL(path.join(ROOT, "src/lib/ops/automations/seeds.ts")).href);
const q = (s) => "'" + s.replace(/'/g, "''") + "'";
let block = "do $seed$\nbegin\n";
for (const f of SEED_FLOWS) {
  block += `  perform pg_temp.ops_seed_flow(\n    ${q(f.seed_key)},\n    ${q(f.name)},\n    ${q(f.description)},\n    $graph$${JSON.stringify(f.graph)}$graph$::jsonb,\n    $settings$${JSON.stringify(f.settings)}$settings$::jsonb\n  );\n`;
}
block += "end $seed$;";
const sql = fs.readFileSync(MIGRATION, "utf8");
const re = /do \$seed\$\nbegin\n[\s\S]*?end \$seed\$;/;
if (!re.test(sql)) throw new Error("Seed block not found in the migration.");
fs.writeFileSync(MIGRATION, sql.replace(re, () => block));
console.log(`Rewrote ${SEED_FLOWS.length} seed flows in ${path.relative(ROOT, MIGRATION)}.`);
