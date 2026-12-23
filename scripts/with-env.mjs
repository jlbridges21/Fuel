#!/usr/bin/env node
// Usage: node scripts/with-env.mjs <envfile> <command...>  — runs a command with extra env vars.
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
const [file, ...cmd] = process.argv.slice(2);
const extra = Object.fromEntries(
  fs.readFileSync(file, "utf8").split("\n").filter((l) => l.trim() && !l.trim().startsWith("#")).map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim()]),
);
// The end-to-end environment talks to fake Apple services in the local stack, with a key made up on the spot.
if (file.endsWith(".env.e2e")) {
  const stack = "http://127.0.0.1:54321";
  const key = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const defaults = {
    APPLE_TEAM_ID: "TESTTEAM01",
    APPLE_SIGNIN_KEY_ID: "TESTSIGNIN",
    APPLE_SIGNIN_PRIVATE_KEY: key,
    APPLE_ID_BASE_URL: `${stack}/apple`,
    APNS_KEY_ID: "TESTPUSH01",
    APNS_PRIVATE_KEY: key,
    APNS_BASE_URL: `http://127.0.0.1:${process.env.FUEL_STACK_APNS_PORT ?? 54322}`,
    // RevenueCat's stand-in (scripts/local-stack/revenuecat.mjs).
    REVENUECAT_API_BASE_URL: `${stack}/revenuecat`,
    REVENUECAT_API_KEY: "sk_local_test",
    REVENUECAT_WEBHOOK_AUTH: "local-test-webhook",
    APP_TEST_ORIGIN: "http://localhost:3200",
    // Never report test errors to a real Sentry project.
    NEXT_PUBLIC_SENTRY_DSN: "",
  };
  for (const [k, v] of Object.entries(defaults)) extra[k] ??= v;
}
// FUEL_STACK_PORT moves the local test stack off its default port (e.g. when another project uses 54321).
if (process.env.FUEL_STACK_PORT) {
  for (const [k, v] of Object.entries(extra)) extra[k] = v.replace(/127\.0\.0\.1:54321\b/g, `127.0.0.1:${process.env.FUEL_STACK_PORT}`);
}
const child = spawn(cmd[0], cmd.slice(1), { stdio: "inherit", env: { ...process.env, ...extra }, shell: false });
child.on("exit", (code) => process.exit(code ?? 0));
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => child.kill(s));
