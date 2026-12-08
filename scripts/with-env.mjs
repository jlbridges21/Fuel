#!/usr/bin/env node
// Usage: node scripts/with-env.mjs <envfile> <command...>  — runs a command with extra env vars.
import { spawn } from "node:child_process";
import fs from "node:fs";
const [file, ...cmd] = process.argv.slice(2);
const extra = Object.fromEntries(
  fs.readFileSync(file, "utf8").split("\n").filter((l) => l.trim() && !l.trim().startsWith("#")).map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim()]),
);
// FUEL_STACK_PORT moves the local test stack off its default port (e.g. when another project uses 54321).
if (process.env.FUEL_STACK_PORT) {
  for (const [k, v] of Object.entries(extra)) extra[k] = v.replace(/127\.0\.0\.1:54321\b/g, `127.0.0.1:${process.env.FUEL_STACK_PORT}`);
}
const child = spawn(cmd[0], cmd.slice(1), { stdio: "inherit", env: { ...process.env, ...extra }, shell: false });
child.on("exit", (code) => process.exit(code ?? 0));
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => child.kill(s));
