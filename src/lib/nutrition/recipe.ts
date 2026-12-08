/**
 * Read a recipe from a web page — no AI. Most recipe sites publish schema.org
 * Recipe data (JSON-LD) for search engines, often with per-serving nutrition.
 * Pure: takes HTML, returns what the page states.
 */

export interface RecipeNutrition {
  calories: number | null;
  protein_g: number | null;
  carbs_g: number | null;
  fat_g: number | null;
  fiber_g: number | null;
  sugar_g: number | null;
  sat_fat_g: number | null;
  sodium_mg: number | null;
  cholesterol_mg: number | null;
}

export interface ParsedRecipe {
  title: string;
  /** Servings the recipe makes, when stated. */
  servings: number | null;
  /** Per serving, when the page publishes nutrition. */
  perServing: RecipeNutrition | null;
  ingredients: string[];
  image: string | null;
  siteName: string | null;
}

const decodeEntities = (s: string) =>
  s
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
const clean = (s: unknown) => (typeof s === "string" ? decodeEntities(s).replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim() : "");

const isRecipe = (o: Record<string, unknown>) => {
  const t = o["@type"];
  return t === "Recipe" || (Array.isArray(t) && t.includes("Recipe"));
};

function findRecipe(node: unknown, depth = 0): Record<string, unknown> | null {
  if (!node || typeof node !== "object" || depth > 6) return null;
  if (Array.isArray(node)) {
    for (const n of node) {
      const r = findRecipe(n, depth + 1);
      if (r) return r;
    }
    return null;
  }
  const o = node as Record<string, unknown>;
  if (isRecipe(o)) return o;
  for (const k of ["@graph", "mainEntity", "itemListElement", "item"]) {
    const r = findRecipe(o[k], depth + 1);
    if (r) return r;
  }
  return null;
}

/** "250 calories", "12 g", "1,200 mg", "0.5g" → number in the stated unit (sodium/cholesterol converted to mg). */
export function parseAmount(v: unknown, kind: "kcal" | "g" | "mg"): number | null {
  if (typeof v === "number") return Number.isFinite(v) && v >= 0 ? v : null;
  if (typeof v !== "string") return null;
  const m = v.replace(/,/g, "").match(/(\d+(?:\.\d+)?)\s*(kcal|calories|cal|mg|g|grams?|milligrams?)?/i);
  if (!m) return null;
  let n = Number(m[1]);
  const unit = (m[2] ?? "").toLowerCase();
  if (kind === "mg" && (unit === "g" || unit.startsWith("gram"))) n *= 1000;
  if (kind === "g" && (unit === "mg" || unit.startsWith("milligram"))) n /= 1000;
  if (kind === "kcal" && /kj/i.test(v)) n /= 4.184;
  return Number.isFinite(n) && n >= 0 && n < 20000 ? Math.round(n * 10) / 10 : null;
}

/** "4", "4 servings", "Serves 6", "8-10 slices", ["6", "6 servings"] → 4 / 6 / 8. */
export function parseServings(y: unknown): number | null {
  const v = Array.isArray(y) ? y.find((x) => typeof x === "number" || /\d/.test(String(x))) : y;
  if (typeof v === "number") return v > 0 && v <= 200 ? v : null;
  const m = String(v ?? "").match(/(\d+(?:\.\d+)?)/);
  const n = m ? Number(m[1]) : NaN;
  return n > 0 && n <= 200 ? n : null;
}

export function parseRecipeHtml(html: string, pageUrl?: string): ParsedRecipe | null {
  const blocks = [...html.matchAll(/<script[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
  let recipe: Record<string, unknown> | null = null;
  let site: string | null = null;
  for (const b of blocks) {
    try {
      const data = JSON.parse(b.trim().replace(/^<!\[CDATA\[|\]\]>$/g, ""));
      recipe = recipe ?? findRecipe(data);
      if (!site) {
        const graph = Array.isArray(data) ? data : ((data as Record<string, unknown>)?.["@graph"] as unknown[]) ?? [data];
        const ws = (graph as Array<Record<string, unknown>>).find((n) => n && (n["@type"] === "WebSite" || n["@type"] === "Organization"));
        if (ws && typeof ws.name === "string") site = clean(ws.name);
      }
    } catch {
      /* some sites ship invalid JSON-LD blocks; skip them */
    }
  }
  if (!recipe) return null;

  const n = (recipe.nutrition ?? null) as Record<string, unknown> | null;
  const nutrition: RecipeNutrition | null = n
    ? {
        calories: parseAmount(n.calories, "kcal"),
        protein_g: parseAmount(n.proteinContent, "g"),
        carbs_g: parseAmount(n.carbohydrateContent, "g"),
        fat_g: parseAmount(n.fatContent, "g"),
        fiber_g: parseAmount(n.fiberContent, "g"),
        sugar_g: parseAmount(n.sugarContent, "g"),
        sat_fat_g: parseAmount(n.saturatedFatContent, "g"),
        sodium_mg: parseAmount(n.sodiumContent, "mg"),
        cholesterol_mg: parseAmount(n.cholesterolContent, "mg"),
      }
    : null;
  // Most sites state nutrition per serving; a few state it for the whole recipe ("servingSize": "1 recipe").
  let perServing = nutrition && nutrition.calories !== null ? nutrition : null;
  const servings = parseServings(recipe.recipeYield);
  if (perServing && n && /whole|entire|1 recipe|full recipe/i.test(String(n.servingSize ?? "")) && servings && servings > 1) {
    const div = (x: number | null) => (x === null ? null : Math.round((x / servings) * 10) / 10);
    perServing = Object.fromEntries(Object.entries(perServing).map(([k, v]) => [k, div(v)])) as unknown as RecipeNutrition;
  }

  const img = recipe.image;
  const image = typeof img === "string" ? img : Array.isArray(img) ? (typeof img[0] === "string" ? img[0] : ((img[0] as Record<string, unknown>)?.url as string) ?? null) : ((img as Record<string, unknown>)?.url as string) ?? null;
  const ingredients = (Array.isArray(recipe.recipeIngredient) ? recipe.recipeIngredient : Array.isArray(recipe.ingredients) ? recipe.ingredients : []).map(clean).filter(Boolean).slice(0, 60);
  let siteName = site;
  if (!siteName && pageUrl) {
    try {
      siteName = new URL(pageUrl).hostname.replace(/^www\./, "");
    } catch {
      siteName = null;
    }
  }
  return {
    title: clean(recipe.name).slice(0, 160) || "Recipe",
    servings,
    perServing,
    ingredients,
    image: image && /^https:\/\//.test(image) ? image : null,
    siteName,
  };
}
