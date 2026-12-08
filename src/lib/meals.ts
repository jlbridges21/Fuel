import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { check, HttpError, type Profile } from "./api";
import { TZDate } from "@date-fns/tz";
import { localDateOf, localHourOf, mealTypeForHour, zonedDateTimeToUtc, todayIn } from "./dates";
import { pickReferenceMatch, searchUsda } from "./food-db";
import { deriveEntrySource, fromPer100g } from "./nutrition/calc";
import type { AiMeta, FoodEntry, Ingredient, LogMethod, MealType, Nutrients } from "./nutrition/types";
import type { MealAnalysis } from "./ai/schemas";
import type { PastMeal } from "./nutrition/learning";
import type { IngredientInput } from "./validation";

export const ENTRY_SELECT = "*, food_entry_ingredients(*), food_entry_photos(id, storage_path, deleted_at)";

interface RawEntry extends Omit<FoodEntry, "ingredients" | "photo_url"> {
  food_entry_ingredients: Array<Ingredient & { position: number }>;
  food_entry_photos?: Array<{ id: string; storage_path: string; deleted_at: string | null }>;
}

const NUM_FIELDS = ["quantity", "grams", "calories", "protein_g", "carbs_g", "fat_g", "fiber_g", "sugar_g", "sat_fat_g", "sodium_mg", "cholesterol_mg"] as const;

function numOrNull(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export async function hydrateEntries(supabase: SupabaseClient, rows: RawEntry[]): Promise<FoodEntry[]> {
  const paths = rows
    .map((r) => r.food_entry_photos?.find((p) => !p.deleted_at)?.storage_path)
    .filter((p): p is string => Boolean(p));
  const urls = new Map<string, string>();
  if (paths.length) {
    const { data } = await supabase.storage.from("meal-photos").createSignedUrls(paths, 60 * 60);
    for (const d of data ?? []) if (d.path && d.signedUrl) urls.set(d.path, d.signedUrl);
  }
  return rows.map((r) => {
    const photo = r.food_entry_photos?.find((p) => !p.deleted_at);
    const ingredients = [...(r.food_entry_ingredients ?? [])]
      .sort((a, b) => a.position - b.position)
      .map((i) => {
        const out = { ...i } as Ingredient & Record<string, unknown>;
        for (const f of NUM_FIELDS) out[f] = numOrNull(i[f as keyof Ingredient]) as never;
        out.quantity = Number(i.quantity);
        delete out.position;
        delete out.entry_id;
        delete out.user_id;
        return out as Ingredient;
      });
    const { food_entry_ingredients: _i, food_entry_photos: _p, ...rest } = r;
    void _i;
    void _p;
    return {
      ...rest,
      serving_multiplier: Number(r.serving_multiplier),
      ingredients,
      photo_url: photo ? urls.get(photo.storage_path) ?? null : null,
      photo_id: photo?.id ?? null,
    };
  });
}

export async function getEntry(supabase: SupabaseClient, id: string): Promise<FoodEntry> {
  const { data, error } = await supabase.from("food_entries").select(ENTRY_SELECT).eq("id", id).is("deleted_at", null).maybeSingle();
  if (error) throw error;
  if (!data) throw new HttpError(404, "not_found", "This meal no longer exists.");
  return (await hydrateEntries(supabase, [data as RawEntry]))[0];
}

/** Compute logged_at, local_date and default meal type for a log request. */
export function resolveLogTime(profile: Profile, localDate: string, time?: string, mealType?: MealType) {
  const tz = profile.timezone;
  let loggedAt: Date;
  if (time) loggedAt = zonedDateTimeToUtc(localDate, time, tz);
  else if (localDate === todayIn(tz)) loggedAt = new Date();
  else {
    const now = new TZDate(new Date(), tz);
    loggedAt = zonedDateTimeToUtc(localDate, `${now.getHours()}:${now.getMinutes()}`, tz);
  }
  const date = localDateOf(loggedAt, tz);
  return {
    logged_at: loggedAt.toISOString(),
    local_date: date,
    timezone: tz,
    meal_type: mealType ?? mealTypeForHour(localHourOf(loggedAt, tz)),
  };
}

export function toIngredientRows(ings: Array<Ingredient | IngredientInput>) {
  return ings.map((i) => ({
    name: i.name,
    quantity: i.quantity,
    unit: i.unit,
    grams: i.grams ?? null,
    calories: i.calories ?? null,
    protein_g: i.protein_g ?? null,
    carbs_g: i.carbs_g ?? null,
    fat_g: i.fat_g ?? null,
    fiber_g: i.fiber_g ?? null,
    sugar_g: i.sugar_g ?? null,
    sat_fat_g: i.sat_fat_g ?? null,
    sodium_mg: i.sodium_mg ?? null,
    cholesterol_mg: i.cholesterol_mg ?? null,
    source: i.source,
    external_id: i.external_id ?? null,
    confidence: i.confidence ?? null,
    is_assumed: i.is_assumed ?? false,
    preparation: i.preparation ?? null,
    note: i.note ?? null,
    ref_per_100g: i.ref_per_100g ?? null,
  }));
}

export async function saveNewEntry(
  supabase: SupabaseClient,
  args: {
    client_request_id: string;
    name: string;
    description?: string | null;
    time: ReturnType<typeof resolveLogTime>;
    method: LogMethod;
    serving_multiplier?: number;
    confidence?: string | null;
    ai_meta?: AiMeta | Record<string, unknown>;
    notes?: string | null;
    ingredients: Array<Ingredient | IngredientInput>;
  },
): Promise<{ id: string; duplicate: boolean }> {
  const source = deriveEntrySource(args.ingredients);
  const res = check(
    await supabase.rpc("save_food_entry", {
      p_entry: {
        client_request_id: args.client_request_id,
        name: args.name.slice(0, 200),
        description: args.description ?? null,
        logged_at: args.time.logged_at,
        local_date: args.time.local_date,
        timezone: args.time.timezone,
        meal_type: args.time.meal_type,
        method: args.method,
        serving_multiplier: args.serving_multiplier ?? 1,
        source,
        confidence: args.confidence ?? null,
        ai_meta: args.ai_meta ?? {},
        notes: args.notes ?? null,
      },
      p_ingredients: toIngredientRows(args.ingredients),
    }),
  ) as { id: string; duplicate: boolean };
  return res;
}

export async function attachPhotos(supabase: SupabaseClient, userId: string, entryId: string, paths: string[], sizes: Record<string, number> = {}) {
  if (!paths.length) return;
  // Only the user's own folder may be referenced.
  const own = paths.filter((p) => p.startsWith(`${userId}/`) && !p.includes(".."));
  if (!own.length) return;
  const rows = own.map((p) => ({ entry_id: entryId, user_id: userId, storage_path: p, bytes: sizes[p] ?? null }));
  await supabase.from("food_entry_photos").upsert(rows, { onConflict: "storage_path" });
}

// ---- AI → ingredients --------------------------------------------------------------

export function aiToIngredients(a: Pick<MealAnalysis, "ingredients">): Ingredient[] {
  return a.ingredients.map((i) => ({
    name: i.name,
    quantity: i.quantity,
    unit: i.unit,
    grams: i.estimated_grams ?? null,
    calories: i.calories,
    protein_g: i.protein_g,
    carbs_g: i.carbs_g,
    fat_g: i.fat_g,
    fiber_g: i.fiber_g,
    sugar_g: i.sugar_g,
    sat_fat_g: i.sat_fat_g,
    sodium_mg: i.sodium_mg,
    cholesterol_mg: i.cholesterol_mg,
    source: "ai" as const,
    confidence: i.confidence,
    is_assumed: !i.visible,
    preparation: i.preparation,
    note: null,
    ref_per_100g: null,
    external_id: null,
    // carried through temporarily for matching
    ...(i.usda_search_term ? { _usda: i.usda_search_term } : {}),
  }));
}

/**
 * Replace AI estimates with USDA reference values where a confident match
 * exists and the gram weight is known. Fails soft: on any error the AI
 * estimate is kept and labeled as such.
 */
export async function enrichWithReference(ings: Ingredient[], maxLookups = 6): Promise<Ingredient[]> {
  const out = [...ings];
  const candidates = out
    .map((ing, idx) => ({ ing: ing as Ingredient & { _usda?: string }, idx }))
    .filter(({ ing }) => ing._usda && ing.grams && ing.grams > 0)
    .slice(0, maxLookups);

  await Promise.all(
    candidates.map(async ({ ing, idx }) => {
      try {
        const results = await searchUsda(ing._usda!, { generic: true, pageSize: 10 });
        const aiCalPerG = ing.calories !== null && ing.grams ? ing.calories / ing.grams : null;
        const match = pickReferenceMatch(ing._usda!, results, aiCalPerG);
        if (!match) return;
        const n = fromPer100g(match.per100g, ing.grams!);
        // Keep AI values for nutrients the reference lacks (still marked AI-derived via source mix is acceptable).
        const merged: Nutrients = { ...n };
        for (const k of Object.keys(n) as Array<keyof Nutrients>) {
          if (merged[k] === null) merged[k] = ing[k];
        }
        out[idx] = {
          ...ing,
          ...merged,
          source: "usda",
          external_id: match.id,
          ref_per_100g: match.per100g,
          note: `USDA: ${match.name}`,
        };
      } catch {
        // keep AI estimate
      }
    }),
  );
  return out.map((i) => {
    const { _usda, ...rest } = i as Ingredient & { _usda?: string };
    void _usda;
    return rest;
  });
}

/** Relevant, approved food-memory items to send as AI context (bounded). */
export async function foodMemoryContext(supabase: SupabaseClient, profile: Profile): Promise<string> {
  if (profile.preferences?.personalization === false) return "";
  const { data } = await supabase
    .from("user_food_preferences")
    .select("category, value")
    .eq("status", "active")
    .order("updated_at", { ascending: false })
    .limit(15);
  if (!data?.length) return "";
  return "Food memory (context only):\n" + data.map((p) => `- ${p.value.slice(0, 200)}`).join("\n");
}

export async function saveSuggestedPreferences(supabase: SupabaseClient, userId: string, suggestions: string[]) {
  const clean = suggestions.map((s) => s.trim()).filter((s) => s.length > 3).slice(0, 2);
  if (!clean.length) return;
  const { data: existing } = await supabase.from("user_food_preferences").select("value").limit(100);
  const have = new Set((existing ?? []).map((e) => e.value.toLowerCase()));
  const rows = clean.filter((s) => !have.has(s.toLowerCase())).map((value) => ({ user_id: userId, category: "other", value, status: "suggested" }));
  if (rows.length) await supabase.from("user_food_preferences").insert(rows);
}

/**
 * Past AI-estimated meals with their raw AI calories and final calories (both
 * for the whole meal, before the portion-eaten multiplier) — the history the
 * personal-accuracy learning works from. Last 180 days, newest first.
 */
export async function aiEstimateHistory(supabase: SupabaseClient): Promise<PastMeal[]> {
  const since = new Date(Date.now() - 180 * 86_400_000).toISOString().slice(0, 10);
  const { data: entries } = await supabase
    .from("food_entries")
    .select("id, name, serving_multiplier, ai_meta")
    .is("deleted_at", null)
    .gte("local_date", since)
    .not("ai_meta->ai_calories", "is", null)
    .order("logged_at", { ascending: false })
    .limit(300);
  if (!entries?.length) return [];
  const { data: totals } = await supabase.from("food_entry_totals").select("entry_id, calories").in("entry_id", entries.map((e) => e.id));
  const cal = new Map((totals ?? []).map((t) => [t.entry_id as string, Number(t.calories)]));
  const out: PastMeal[] = [];
  for (const e of entries) {
    const ai = Number((e.ai_meta as AiMeta | null)?.ai_calories);
    const total = cal.get(e.id);
    const mult = Number(e.serving_multiplier) || 1;
    if (!(ai > 0) || total === undefined || !Number.isFinite(total)) continue;
    out.push({ name: e.name, aiCalories: ai, finalCalories: total / mult });
  }
  return out;
}

