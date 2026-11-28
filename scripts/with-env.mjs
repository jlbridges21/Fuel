#!/usr/bin/env node
// Usage: node scripts/with-env.mjs <envfile> <command...>  — runs a command with extra env vars.
import { spawn } from "node:child_process";
import fs from "node:fs";
const [file, ...cmd] = process.argv.slice(2);
const extra = Object.fromEntries(
  fs.readFileSync(file, "utf8").split("\n").filter((l) => l.trim() && !l.trim().startsWith("#")).map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim()]),
);
const child = spawn(cmd[0], cmd.slice(1), { stdio: "inherit", env: { ...process.env, ...extra }, shell: false });
child.on("exit", (code) => process.exit(code ?? 0));
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => child.kill(s));
