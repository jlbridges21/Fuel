import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      // Fuel intentionally initializes some state once from browser-only APIs
      // (localStorage, Notification, navigator) or from async query data in
      // effects, to avoid SSR hydration mismatches. Keep visible as a warning.
      "react-hooks/set-state-in-effect": "warn",
    },
  },
  globalIgnores(["public/sw.js", "playwright-report/**", "test-results/**", "ios/**", "ios-web/**", ".ios-build.nosync/**"]),
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
