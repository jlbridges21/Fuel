#!/usr/bin/env node
/**
 * Verifies that no server-side secret appears in the client JavaScript bundle.
 * Run after `npm run build` (with your real env vars loaded).
 */
import fs from "node:fs";
import path from "node:path";

const dir = path.resolve(".next/static");
if (!fs.existsSync(dir)) {
  console.error("Run `npm run build` first.");
  process.exit(1);
}
const secretNames = ["SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY", "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "USDA_API_KEY", "VAPID_PRIVATE_KEY", "CRON_SECRET"];
const values = secretNames.map((n) => [n, process.env[n]]).filter(([, v]) => v && v.length >= 8);
const patterns = [/sk-ant-[A-Za-z0-9_-]{10,}/, /sk-(proj-)?[A-Za-z0-9]{20,}/, /sb_secret_[A-Za-z0-9_-]{10,}/, /"role"\s*:\s*"service_role"/];
let problems = 0;
const walk = (d) => {
  for (const f of fs.readdirSync(d)) {
    const p = path.join(d, f);
    if (fs.statSync(p).isDirectory()) walk(p);
    else if (/\.(js|css|json|txt|map)$/.test(f)) {
      const text = fs.readFileSync(p, "utf8");
      const fail = (msg) => {
        problems++;
        console.error(msg);
      };
      for (const [n, v] of values) if (text.includes(v)) fail(`✗ ${n} found in ${p}`);
      for (const re of patterns) if (re.test(text)) fail(`✗ secret-like pattern ${re} in ${p}`);
      for (const n of secretNames) if (text.includes(`process.env.${n}`)) fail(`✗ reference to ${n} in ${p}`);
    }
  }
};
walk(dir);
console.log(problems ? `${problems} problem(s) found` : `✓ No secrets found in client bundle (${values.length} configured secret values checked)`);
process.exit(problems ? 1 : 0);
