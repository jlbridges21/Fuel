import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests run the real Next.js app (API routes included) against a
 * local Supabase-compatible stack: real PostgreSQL + PostgREST (RLS enforced)
 * with emulated auth/storage. AI calls use the deterministic test double
 * (FUEL_MOCK_AI=1, refused in production builds) so tests cost nothing.
 */
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: "http://localhost:3100",
    trace: "retain-on-failure",
    ...devices["iPhone 13"],
    browserName: "chromium",
    launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] },
    permissions: ["camera"],
  },
  webServer: [
    { command: "node scripts/local-stack/stack.mjs", url: `http://127.0.0.1:${process.env.FUEL_STACK_PORT ?? 54321}/health`, reuseExistingServer: true, timeout: 60_000 },
    { command: "npm run dev:e2e", url: "http://localhost:3100/login", reuseExistingServer: true, timeout: 120_000 },
    // The iPhone app's pages, for tests/e2e/ios-app.spec.ts. Built fresh each run unless already being served.
    { command: "node scripts/build-ios-web.mjs && node scripts/serve-ios-web.mjs", url: "http://localhost:3200/login", reuseExistingServer: true, timeout: 300_000 },
  ],
});
