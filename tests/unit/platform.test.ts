import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { aggregate, resolveRange, type UsageRow } from "@/lib/admin";
import { computeCost, estimateCost, priceFor, projectMonthEnd, type PriceRow } from "@/lib/ai/pricing";
import * as aiSchemas from "@/lib/ai/schemas";
import { correctionSchema, labelSchema, mealAnalysisSchema, toProviderJsonSchema } from "@/lib/ai/schemas";
import { defaultSettings, mergeSettings } from "@/lib/ai/settings";
import { csvCell, toCsv } from "@/lib/csv";
import { pickReferenceMatch, type FoodSearchResult } from "@/lib/food-db";
import { dueOccurrence } from "@/lib/notifications";

const haiku: PriceRow = { provider: "anthropic", model: "claude-haiku-5-5", input_per_mtok: 0.1, output_per_mtok: 0.5, cached_input_per_mtok: 0.01, audio_per_minute: 0, effective_from: "2026-11-01" };

describe("AI cost calculation", () => {
  it("prices tokens at full precision", () => {
    const c = computeCost(haiku, { inputTokens: 2500, outputTokens: 900, cachedInputTokens: 1000 });
    expect(c).toBeCloseTo(0.00025 + 0.00045 + 0.00001, 12);
  });
  it("does not round per request (sums stay exact)", () => {
    const one = computeCost(haiku, { inputTokens: 1, outputTokens: 1 });
    expect(one).toBeGreaterThan(0);
    expect(one * 1_000_000).toBeCloseTo(0.6, 9);
  });
  it("prices audio by duration", () => {
    const t: PriceRow = { ...haiku, model: "gpt-4o-mini-transcribe", provider: "openai", input_per_mtok: 0, output_per_mtok: 0, audio_per_minute: 0.003 };
    expect(computeCost(t, { audioSeconds: 30 })).toBeCloseTo(0.0015, 10);
  });
  it("selects the price version in effect at request time", () => {
    const rows = [haiku, { ...haiku, input_per_mtok: 0.2, effective_from: "2027-01-01" }];
    expect(priceFor(rows, "anthropic", "claude-haiku-5-5", new Date("2026-12-15"))?.input_per_mtok).toBe(0.1);
    expect(priceFor(rows, "anthropic", "claude-haiku-5-5", new Date("2027-02-01"))?.input_per_mtok).toBe(0.2);
    expect(priceFor(rows, "anthropic", "unknown", new Date())).toBeNull();
  });
  it("reservation estimate is a small positive amount for a photo scan", () => {
    const e = estimateCost(haiku, { promptChars: 4000, images: 1, maxOutputTokens: 3000 });
    expect(e).toBeGreaterThan(0.0005);
    expect(e).toBeLessThan(0.01);
  });
  it("month-end projection is withheld early in the month", () => {
    expect(projectMonthEnd(0.1, new Date("2026-11-01T05:00:00Z")).projected).toBeNull();
    const p = projectMonthEnd(0.5, new Date("2026-11-11T00:00:00Z"));
    expect(p.projected).toBeCloseTo(1.5, 5);
    expect(p.reliable).toBe(true);
  });
});

describe("AI response validation", () => {
  const valid = {
    contains_food: true,
    meal_name: "Eggs",
    description: "Two eggs",
    confidence: "high",
    confidence_score: 8,
    confidence_reason: "",
    portion_note: "",
    brand: " ",
    ingredients: [
      { name: "Egg", quantity: 2, unit: "piece", estimated_grams: 100, preparation: "scrambled", visible: true, confidence: "high", usda_search_term: "egg scrambled", calories: 148, protein_g: 10, carbs_g: 1, fat_g: 11, fiber_g: 0, sugar_g: 1, sat_fat_g: 3, sodium_mg: 140, cholesterol_mg: 370 },
    ],
    assumptions: [],
    uncertainties: [],
    clarification_questions: [],
    water_ml: null,
    suggested_preferences: [],
  };
  it("accepts well-formed output and nullable nutrients", () => {
    const parsed = mealAnalysisSchema.safeParse(valid);
    expect(parsed.success).toBe(true);
    // Blank optional text from the model becomes null for the app.
    expect(parsed.data?.portion_note).toBeNull();
    expect(parsed.data?.brand).toBeNull();
    expect(parsed.data?.ingredients[0].preparation).toBe("scrambled");
    expect(mealAnalysisSchema.safeParse({ ...valid, ingredients: [{ ...valid.ingredients[0], fiber_g: null }] }).success).toBe(true);
  });
  it("rejects malformed or hostile output", () => {
    expect(mealAnalysisSchema.safeParse({ ...valid, ingredients: [{ ...valid.ingredients[0], quantity: -1 }] }).success).toBe(false);
    expect(mealAnalysisSchema.safeParse({ ...valid, confidence: "certain" }).success).toBe(false);
    expect(mealAnalysisSchema.safeParse({ ...valid, ingredients: "DROP TABLE" }).success).toBe(false);
    expect(mealAnalysisSchema.safeParse(null).success).toBe(false);
  });
  it("produces provider JSON schemas with strict objects and no unsupported constraints", () => {
    for (const s of [mealAnalysisSchema, correctionSchema, labelSchema] as z.ZodType[]) {
      const js = toProviderJsonSchema(s);
      const text = JSON.stringify(js);
      expect(text).not.toMatch(/"(minimum|maximum|maxLength|maxItems|minLength|exclusiveMinimum)"/);
      const check = (n: unknown): void => {
        if (Array.isArray(n)) return n.forEach(check);
        if (n && typeof n === "object") {
          const o = n as Record<string, unknown>;
          if (o.type === "object" && o.properties) {
            expect(o.additionalProperties).toBe(false);
            expect(o.required).toEqual(Object.keys(o.properties as object));
          }
          Object.values(o).forEach(check);
        }
      };
      check(js);
    }
  });
  it("keeps every structured-output schema within Anthropic's 16 union-parameter limit", () => {
    const schemas = Object.entries(aiSchemas).filter(([, v]) => v instanceof z.ZodType) as Array<[string, z.ZodType]>;
    expect(schemas.length).toBeGreaterThan(5);
    for (const [name, s] of schemas) {
      let unions = 0;
      const walk = (n: unknown): void => {
        if (Array.isArray(n)) return n.forEach(walk);
        if (n && typeof n === "object") {
          const o = n as Record<string, unknown>;
          if (Array.isArray(o.type) || Array.isArray(o.anyOf)) unions++;
          Object.values(o).forEach(walk);
        }
      };
      walk(toProviderJsonSchema(s));
      expect(unions, `${name} has ${unions} union-typed parameters`).toBeLessThanOrEqual(16);
    }
  });
});

describe("settings", () => {
  it("defaults to the low-cost model and $2 per person", () => {
    const d = defaultSettings();
    expect(d.budget).toEqual({ perUserMonthlyUsd: 2, totalAlertUsd: 25 });
    expect(d.models.photo.model).toMatch(/haiku|gpt-5/);
  });
  it("never reads the old app-wide budget as a per-person limit", () => {
    const old = { warnPct1: 75, warnPct2: 90, hardLimit: true, essentialOnlyPct: 90 };
    expect(mergeSettings({ budget: { monthlyUsd: 50, ...old } }).budget).toEqual({ perUserMonthlyUsd: 2, totalAlertUsd: 50 });
    expect(mergeSettings({ budget: { monthlyUsd: 2, ...old } }).budget).toEqual({ perUserMonthlyUsd: 2, totalAlertUsd: 25 });
    expect(mergeSettings({ budget: { monthlyUsd: 50, perUserMonthlyUsd: 3, totalAlertUsd: 10 } }).budget).toEqual({ perUserMonthlyUsd: 3, totalAlertUsd: 10 });
  });
  it("ignores the retired MONTHLY_AI_BUDGET_USD variable", () => {
    vi.stubEnv("MONTHLY_AI_BUDGET_USD", "500");
    vi.stubEnv("AI_BUDGET_PER_USER_USD", "1.5");
    expect(defaultSettings().budget).toEqual({ perUserMonthlyUsd: 1.5, totalAlertUsd: 25 });
    vi.unstubAllEnvs();
  });
  it("merges stored overrides and falls back on invalid data", () => {
    expect(mergeSettings({ budget: { perUserMonthlyUsd: 5 } }).budget.perUserMonthlyUsd).toBe(5);
    expect(mergeSettings({ budget: { perUserMonthlyUsd: "lots" } }).budget.perUserMonthlyUsd).toBe(2);
    expect(mergeSettings(null).features.photo).toBe(true);
  });
});

describe("CSV export safety", () => {
  it("neutralizes spreadsheet formulas in user text", () => {
    expect(csvCell("=HYPERLINK(\"x\")")).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell("+1")).toBe("'+1");
    expect(csvCell("@cmd")).toBe("'@cmd");
    expect(csvCell(-5)).toBe("-5"); // numbers are not text
    expect(csvCell("a,b")).toBe('"a,b"');
  });
  it("builds rows", () => {
    expect(toCsv(["a", "b"], [[1, null]])).toBe("a,b\r\n1,\r\n");
  });
});

describe("reference matching", () => {
  const r = (name: string, cal: number, dataType = "SR Legacy"): FoodSearchResult => ({ source: "usda", id: name, name, brand: null, dataType, per100g: { calories: cal }, serving: null });
  it("picks a clearly matching generic entry", () => {
    const m = pickReferenceMatch("chicken breast roasted", [r("Chicken, broilers or fryers, breast, meat only, cooked, roasted", 165), r("Chicken breast tenders, breaded, cooked", 263)], 1.65);
    expect(m?.per100g.calories).toBe(165);
  });
  it("rejects matches with implausible energy density", () => {
    expect(pickReferenceMatch("rice white cooked", [r("Rice, white, long-grain, regular, cooked", 130)], 3.6)).toBeNull();
  });
  it("rejects raw/cooked conflicts", () => {
    expect(pickReferenceMatch("rice white cooked", [r("Rice, white, long-grain, raw", 365)], null)).toBeNull();
  });
  it("never uses branded entries or partial name matches", () => {
    expect(pickReferenceMatch("greek yogurt", [r("Yogurt, plain", 61), r("Greek yogurt", 59, "Branded")], null)).toBeNull();
  });
});

describe("notification scheduling", () => {
  const pref = { user_id: "u", kind: "lunch" as const, enabled: true, time_local: "12:30:00", days: [1, 2, 3, 4, 5] };
  it("is due within the window on enabled days in the user's zone", () => {
    // Friday 2026-11-27 12:35 in Chicago = 18:35 UTC
    expect(dueOccurrence(pref, "America/Chicago", new Date("2026-11-27T18:35:00Z"))).toBe("2026-11-27");
    expect(dueOccurrence(pref, "America/Chicago", new Date("2026-11-27T18:50:00Z"))).toBeNull();
    expect(dueOccurrence(pref, "America/Chicago", new Date("2026-11-28T18:35:00Z"))).toBeNull(); // Saturday
    expect(dueOccurrence({ ...pref, enabled: false }, "America/Chicago", new Date("2026-11-27T18:35:00Z"))).toBeNull();
  });
  it("handles DST by using wall-clock time", () => {
    const daily = { ...pref, days: [0, 1, 2, 3, 4, 5, 6], time_local: "08:00" };
    expect(dueOccurrence(daily, "America/Chicago", new Date("2026-03-07T14:05:00Z"))).toBe("2026-03-07");
    expect(dueOccurrence(daily, "America/Chicago", new Date("2026-03-09T13:05:00Z"))).toBe("2026-03-09");
  });
});

describe("admin aggregation", () => {
  const row = (over: Partial<UsageRow>): UsageRow => ({ id: "x", user_id: "u1", feature: "photo", provider: "anthropic", model: "claude-haiku-5-5", status: "success", input_tokens: 1000, output_tokens: 500, cached_input_tokens: 0, audio_seconds: null, estimated_cost_usd: 0.001, duration_ms: 2000, error_category: null, created_at: "2026-11-27T00:00:00Z", ...over });
  it("groups cost, share and averages; ignores blocked/pending", () => {
    const a = aggregate([row({}), row({ estimated_cost_usd: 0.003 }), row({ feature: "coach", estimated_cost_usd: 0.004 }), row({ status: "blocked", estimated_cost_usd: 0 })], (r) => r.feature);
    expect(a[0].key).toBe("photo");
    expect(a[0].requests).toBe(2);
    expect(a[0].cost).toBeCloseTo(0.004);
    expect(a[0].share).toBeCloseTo(0.5);
    expect(a[0].avgDurationMs).toBe(2000);
  });
  it("resolves date ranges", () => {
    const now = new Date("2026-11-27T15:00:00Z");
    expect(resolveRange({ range: "month" }, now).start).toBe("2026-11-01T00:00:00.000Z");
    expect(resolveRange({ range: "prev_month" }, now)).toEqual({ start: "2026-10-01T00:00:00.000Z", end: "2026-11-01T00:00:00.000Z" });
    expect(resolveRange({ range: "all" }, now)).toEqual({ start: null, end: null });
  });
});
