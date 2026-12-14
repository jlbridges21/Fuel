import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The admin platform must never read individual health data. Scan every admin
 * source file for health table names and photo storage buckets.
 */
const ROOT = path.resolve(__dirname, "../..");
const DIRS = ["src/app/ops", "src/app/api/ops", "src/lib/ops"];
const HEALTH_TABLES = [
  "food_entries",
  "food_entry_ingredients",
  "food_entry_photos",
  "weight_entries",
  "body_measurements",
  "progress_photos",
  "user_health_profiles",
  "nutrition_goals",
  "water_entries",
  "coach_messages",
  "coach_conversations",
];
/** Exactly one file may mention them: the comment-only marker explaining that aggregates live in SQL. */
const ALLOW = new Set(["src/lib/ops/aggregates-allowlist.ts"]);
const PHOTO_BUCKETS = /meal[-_]photos|progress[-_]photos|\.storage\s*\.from\s*\(/;

function walk(dir: string): string[] {
  const abs = path.join(ROOT, dir);
  let entries: string[] = [];
  try {
    entries = readdirSync(abs);
  } catch {
    return [];
  }
  return entries.flatMap((name) => {
    const rel = path.join(dir, name);
    return statSync(path.join(ROOT, rel)).isDirectory() ? walk(rel) : /\.(ts|tsx|js|mjs|sql|json)$/.test(name) ? [rel] : [];
  });
}

const files = DIRS.flatMap(walk);

describe("admin privacy: no individual health data", () => {
  it("finds the admin source files", () => {
    expect(files.length).toBeGreaterThan(5);
    expect(files).toContain("src/lib/ops/aggregates-allowlist.ts");
  });

  it("never names a health table outside the allow-list", () => {
    const pattern = new RegExp(`\\b(${HEALTH_TABLES.join("|")})\\b`);
    const offenders = files
      .filter((f) => !ALLOW.has(f))
      .flatMap((f) =>
        readFileSync(path.join(ROOT, f), "utf8")
          .split("\n")
          .map((line, i) => ({ f, line: i + 1, hit: line.match(pattern)?.[1] }))
          .filter((x) => x.hit)
          .map((x) => `${x.f}:${x.line} (${x.hit})`),
      );
    expect(offenders).toEqual([]);
  });

  it("never touches meal or progress photo storage", () => {
    const offenders = files.filter((f) => PHOTO_BUCKETS.test(readFileSync(path.join(ROOT, f), "utf8")));
    expect(offenders).toEqual([]);
  });

  it("the allow-list file is comments only", () => {
    const src = readFileSync(path.join(ROOT, "src/lib/ops/aggregates-allowlist.ts"), "utf8");
    const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "").trim();
    expect(code === "" || code === "export {};").toBe(true);
  });
});
