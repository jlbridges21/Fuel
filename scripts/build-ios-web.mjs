#!/usr/bin/env node
/**
 * Builds the web part of the iPhone app into ios-web/ (then `npx cap sync ios`
 * copies it into the Xcode project). `npm run ios:sync` does both.
 *
 * It is the same code as the website, exported as static files. Pages that
 * need our server or don't belong in the app are left out: the build works on
 * a copy of src/ in .ios-build.nosync/, so the normal web build is never touched.
 *
 * Nothing about servers or keys is baked in. Xcode's Debug and Release
 * settings supply those when the app starts (ios/App/Config/*.xcconfig).
 */
import { scaleText } from "./scale-text.mjs";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const STAGE = path.join(ROOT, ".ios-build.nosync");
const OUT = path.join(ROOT, "ios-web");

/** Not in the app: server code, the marketing site, admin and support inbox, and web-only pages. */
const LEAVE_OUT = [
  "proxy.ts",
  "app/api",
  "app/auth",
  "app/ops",
  "app/site",
  "app/offline",
  "app/manifest.ts",
  "app/robots.ts",
  "app/unsubscribe",
  "app/cancel-survey",
  "app/(auth)/setup",
  "app/(app)/admin",
  "app/(app)/profile/support",
  "app/(app)/profile/integrations/apple-health",
];
/** Large files only the website uses. */
const PUBLIC_LEAVE_OUT = ["email", "sw.js", "site", "og", "og.png", "icons/screenshots"];

const src = path.join(ROOT, "src");
fs.rmSync(STAGE, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
fs.mkdirSync(STAGE, { recursive: true });
const skip = new Set(LEAVE_OUT.map((p) => path.join(src, p)));
fs.cpSync(src, path.join(STAGE, "src"), { recursive: true, filter: (f) => !skip.has(f) });
const publicDir = path.join(ROOT, "public");
const skipPublic = new Set(PUBLIC_LEAVE_OUT.map((p) => path.join(publicDir, p)));
fs.cpSync(publicDir, path.join(STAGE, "public"), { recursive: true, filter: (f) => !skipPublic.has(f) });
for (const f of ["package.json", "tsconfig.json"]) fs.copyFileSync(path.join(ROOT, f), path.join(STAGE, f));

// /meal/<id> needs a server. In the app the same page lives at /meal?id=<id> (see mealHref).
const meal = path.join(STAGE, "src/app/(app)/meal");
fs.copyFileSync(path.join(meal, "[id]/page.tsx"), path.join(meal, "page.tsx"));
fs.rmSync(path.join(meal, "[id]"), { recursive: true });

fs.writeFileSync(
  path.join(STAGE, "next.config.mjs"),
  `export default {
  output: "export",
  images: { unoptimized: true },
  poweredByHeader: false,
  // Checked by the normal typecheck; this copy leaves files out on purpose.
  typescript: { ignoreBuildErrors: true },
  turbopack: {
    root: ${JSON.stringify(ROOT)},
    rules: { "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" } },
  },
};
`,
);

// Only what the bundle needs: no key or address from this machine's environment can end up inside it.
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("NEXT_PUBLIC_")));
execFileSync(process.execPath, [path.join(ROOT, "node_modules/next/dist/bin/next"), "build", STAGE], {
  cwd: STAGE,
  stdio: "inherit",
  env: { ...env, NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1", NEXT_PUBLIC_NATIVE: "1", NEXT_PUBLIC_APP_URL: "https://app.pointandeat.com" },
});

// iCloud may be copying a file into the old folder at this very moment.
fs.rmSync(OUT, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
fs.renameSync(path.join(STAGE, "out"), OUT);

const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
// Photos and logos that only the website uses.
const code = walk(OUT).filter((f) => /\.(html|js|css|txt)$/.test(f)).map((f) => fs.readFileSync(f, "utf8")).join("\n");
for (const dir of ["brand", "icons"]) {
  const base = path.join(OUT, dir);
  if (fs.existsSync(base)) for (const f of walk(base)) if (!code.includes(`/${path.relative(OUT, f)}`)) fs.rmSync(f);
}

// Text follows the iPhone's text size setting (TextSize in ShellViewController.swift).
for (const f of walk(OUT).filter((f) => f.endsWith(".css"))) fs.writeFileSync(f, scaleText(fs.readFileSync(f, "utf8")));

const files = walk(OUT).map((f) => path.relative(OUT, f));
const need = ["index.html", "login.html", "signup.html", "meal.html", "progress.html", "onboarding.html", "profile/account.html", "privacy.html"];
const missing = need.filter((f) => !files.includes(f));
if (missing.length) throw new Error(`The app bundle is missing ${missing.join(", ")}`);
const leaked = files.filter((f) => /^(admin|ops|site|api|setup)(\/|\.)|^profile\/support/.test(f));
if (leaked.length) throw new Error(`Pages that must not be in the app: ${leaked.join(", ")}`);
const bytes = files.reduce((n, f) => n + fs.statSync(path.join(OUT, f)).size, 0);
console.log(`\niPhone app bundle: ios-web/ (${files.filter((f) => f.endsWith(".html")).length} pages, ${(bytes / 1e6).toFixed(1)} MB)`);
