import "server-only";
import { createHash } from "crypto";
import { logAppError } from "./api";
import { serverEnv } from "./env";
import type { Nutrients } from "./nutrition/types";
import { createAdminClient } from "./supabase/server";

/**
 * Reference nutrition databases:
 *  - USDA FoodData Central (public domain / CC0) — generic & branded foods.
 *  - Open Food Facts (ODbL) — barcode lookups. Attribution shown in the app.
 * Results are cached in `nutrition_cache` to minimize API calls.
 */

export interface FoodSearchResult {
  source: "usda" | "off";
  id: string;
  name: string;
  brand: string | null;
  dataType: string | null;
  /** Nutrients per 100 g (or 100 ml for some branded liquids). */
  per100g: Partial<Nutrients>;
  serving: { quantity: number; unit: string; grams: number | null; text: string | null } | null;
}

const USDA_BASE = "https://api.nal.usda.gov/fdc/v1";
const OFF_BASE = "https://world.openfoodfacts.org/api/v2";
const USER_AGENT = "PointAndEat/1.0 (private nutrition tracker)";
const TIMEOUT_MS = 5000;

async function cached<T>(key: string, source: "usda" | "off", ttlDays: number, fetcher: () => Promise<T | null>): Promise<T | null> {
  const db = createAdminClient();
  const cacheKey = createHash("sha256").update(key).digest("hex");
  const { data: hit } = await db
    .from("nutrition_cache")
    .select("data, expires_at")
    .eq("cache_key", cacheKey)
    .maybeSingle();
  if (hit && new Date(hit.expires_at) > new Date()) return hit.data as T;
  const fresh = await fetcher();
  if (fresh !== null) {
    await db.from("nutrition_cache").upsert({
      cache_key: cacheKey,
      source,
      data: fresh,
      fetched_at: new Date().toISOString(),
      expires_at: new Date(Date.now() + ttlDays * 86_400_000).toISOString(),
    });
  }
  return fresh;
}

async function fetchJson(url: string, headers: Record<string, string> = {}): Promise<unknown> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { headers: { "User-Agent": USER_AGENT, ...headers }, signal: ctrl.signal, cache: "no-store" });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(t);
  }
}

// ---- USDA -------------------------------------------------------------------

const USDA_NUTRIENT_NUMBERS: Record<string, keyof Nutrients> = {
  "208": "calories",
  "957": "calories", // Atwater general (Foundation foods)
  "958": "calories", // Atwater specific
  "203": "protein_g",
  "205": "carbs_g",
  "204": "fat_g",
  "291": "fiber_g",
  "269": "sugar_g",
  "606": "sat_fat_g",
  "307": "sodium_mg",
  "601": "cholesterol_mg",
};

interface UsdaFood {
  fdcId: number;
  description: string;
  dataType?: string;
  brandOwner?: string;
  brandName?: string;
  servingSize?: number;
  servingSizeUnit?: string;
  householdServingFullText?: string;
  foodNutrients?: Array<{ nutrientNumber?: string; unitName?: string; value?: number }>;
}

function parseUsda(f: UsdaFood): FoodSearchResult {
  const per100g: Partial<Nutrients> = {};
  for (const n of f.foodNutrients ?? []) {
    const key = n.nutrientNumber ? USDA_NUTRIENT_NUMBERS[n.nutrientNumber] : undefined;
    if (!key || typeof n.value !== "number") continue;
    if (key === "calories" && n.unitName && n.unitName.toUpperCase() !== "KCAL") continue;
    // Prefer 208 for energy; Atwater values only fill gaps.
    if (key === "calories" && per100g.calories !== undefined && n.nutrientNumber !== "208") continue;
    per100g[key] = n.value;
  }
  const unit = (f.servingSizeUnit ?? "").toLowerCase();
  const servingGrams = f.servingSize && (unit === "g" || unit === "grm") ? f.servingSize : null;
  return {
    source: "usda",
    id: String(f.fdcId),
    name: titleCase(f.description),
    brand: f.brandName || f.brandOwner || null,
    dataType: f.dataType ?? null,
    per100g,
    serving: f.servingSize
      ? { quantity: 1, unit: "serving", grams: servingGrams, text: f.householdServingFullText ?? `${f.servingSize} ${f.servingSizeUnit ?? ""}`.trim() }
      : null,
  };
}

function titleCase(s: string) {
  const lower = s.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

export async function searchUsda(query: string, opts: { generic?: boolean; pageSize?: number } = {}): Promise<FoodSearchResult[]> {
  const q = query.trim().slice(0, 100);
  if (!q) return [];
  const dataType = opts.generic ? "Foundation,SR Legacy,Survey (FNDDS)" : "Foundation,SR Legacy,Survey (FNDDS),Branded";
  const pageSize = opts.pageSize ?? 15;
  const key = `usda:search:${dataType}:${pageSize}:${q.toLowerCase()}`;
  try {
    return (
      (await cached(key, "usda", 30, async () => {
        const url = `${USDA_BASE}/foods/search?api_key=${encodeURIComponent(serverEnv.usdaKey ?? "DEMO_KEY")}&query=${encodeURIComponent(q)}&dataType=${encodeURIComponent(dataType)}&pageSize=${pageSize}`;
        const json = (await fetchJson(url)) as { foods?: UsdaFood[] } | null;
        return (json?.foods ?? []).map(parseUsda).filter((r) => r.per100g.calories !== undefined);
      })) ?? []
    );
  } catch (e) {
    await logAppError("nutrition_db", "USDA search failed", { detail: { reason: e instanceof Error ? e.message : "unknown" } });
    throw new Error("usda_unavailable");
  }
}

// ---- Open Food Facts ------------------------------------------------------------

interface OffProduct {
  product_name?: string;
  brands?: string;
  serving_size?: string;
  serving_quantity?: number | string;
  nutriments?: Record<string, number | string | undefined>;
}

function offNum(n: OffProduct["nutriments"], key: string): number | undefined {
  const v = n?.[key];
  const num = typeof v === "string" ? Number(v) : v;
  return typeof num === "number" && Number.isFinite(num) ? num : undefined;
}

export async function lookupBarcode(barcode: string): Promise<FoodSearchResult | null> {
  const code = barcode.replace(/\D/g, "");
  if (code.length < 6 || code.length > 14) return null;
  try {
    return await cached(`off:barcode:${code}`, "off", 7, async () => {
      const json = (await fetchJson(
        `${OFF_BASE}/product/${code}.json?fields=product_name,brands,serving_size,serving_quantity,nutriments`,
      )) as { status?: number; product?: OffProduct } | null;
      if (!json || json.status !== 1 || !json.product) return null;
      const p = json.product;
      const n = p.nutriments;
      const kcal = offNum(n, "energy-kcal_100g") ?? (offNum(n, "energy_100g") !== undefined ? offNum(n, "energy_100g")! / 4.184 : undefined);
      const sodiumG = offNum(n, "sodium_100g");
      const cholG = offNum(n, "cholesterol_100g");
      const per100g: Partial<Nutrients> = {
        calories: kcal ?? null,
        protein_g: offNum(n, "proteins_100g") ?? null,
        carbs_g: offNum(n, "carbohydrates_100g") ?? null,
        fat_g: offNum(n, "fat_100g") ?? null,
        fiber_g: offNum(n, "fiber_100g") ?? null,
        sugar_g: offNum(n, "sugars_100g") ?? null,
        sat_fat_g: offNum(n, "saturated-fat_100g") ?? null,
        sodium_mg: sodiumG !== undefined ? sodiumG * 1000 : null,
        cholesterol_mg: cholG !== undefined ? cholG * 1000 : null,
      };
      const sq = Number(p.serving_quantity);
      return {
        source: "off" as const,
        id: code,
        name: p.product_name?.trim() || "Unnamed product",
        brand: p.brands?.split(",")[0]?.trim() || null,
        dataType: "Open Food Facts",
        per100g,
        serving: p.serving_size ? { quantity: 1, unit: "serving", grams: Number.isFinite(sq) && sq > 0 ? sq : null, text: p.serving_size } : null,
      };
    });
  } catch (e) {
    await logAppError("nutrition_db", "Open Food Facts lookup failed", { detail: { reason: e instanceof Error ? e.message : "unknown" } });
    throw new Error("off_unavailable");
  }
}

// ---- Matching AI ingredients to reference data ---------------------------------------

const STOP = new Set(["and", "with", "of", "the", "a", "in", "or", "raw", "cooked", "fresh"]);
const STATE_WORDS = ["raw", "cooked", "boiled", "baked", "roasted", "grilled", "fried", "steamed", "broiled", "dry", "uncooked"];

function tokens(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length > 1 && !STOP.has(t));
}

/**
 * Choose a reference match only when it is clearly the same food:
 * all query tokens must appear, raw/cooked state must not conflict, and the
 * energy density must be within a plausible range of the AI estimate.
 */
export function pickReferenceMatch(
  term: string,
  results: FoodSearchResult[],
  aiCaloriesPerGram: number | null,
): FoodSearchResult | null {
  const qTokens = tokens(term);
  if (!qTokens.length) return null;
  const qState = STATE_WORDS.filter((w) => term.toLowerCase().includes(w));
  let best: { r: FoodSearchResult; score: number } | null = null;
  for (const r of results) {
    if (r.source !== "usda" || r.dataType === "Branded") continue;
    if (r.per100g.calories === undefined || r.per100g.calories === null) continue;
    const name = r.name.toLowerCase();
    const nTokens = new Set(tokens(name));
    const covered = qTokens.filter((t) => nTokens.has(t) || nTokens.has(t.replace(/s$/, "")) || nTokens.has(t + "s")).length;
    if (covered < qTokens.length) continue;
    const rState = STATE_WORDS.filter((w) => name.includes(w));
    const rawConflict =
      (qState.includes("raw") || qState.includes("uncooked") || qState.includes("dry")) !==
      (rState.includes("raw") || rState.includes("uncooked") || rState.includes("dry"));
    if (qState.length && rState.length && rawConflict) continue;
    if (aiCaloriesPerGram !== null && aiCaloriesPerGram > 0) {
      const ratio = r.per100g.calories / 100 / aiCaloriesPerGram;
      if (ratio < 0.6 || ratio > 1.6) continue;
    }
    // Prefer shorter, more generic descriptions and Foundation/SR data.
    const extra = nTokens.size - covered;
    const typeBonus = r.dataType === "Foundation" || r.dataType === "SR Legacy" ? 1 : 0;
    const score = covered * 3 - extra + typeBonus;
    if (!best || score > best.score) best = { r, score };
  }
  return best?.r ?? null;
}
