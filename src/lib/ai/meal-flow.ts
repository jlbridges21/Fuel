import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { HttpError, type Profile } from "../api";
import { aiEstimateHistory, aiToIngredients, attachPhotos, enrichWithReference, foodMemoryContext, getEntry, resolveLogTime, saveNewEntry, saveSuggestedPreferences } from "../meals";
import { finalConfidence, personalAdjustment, similarCount } from "../nutrition/learning";
import { scaleIngredients } from "../nutrition/corrections";
import type { FoodEntry, LogMethod, MealType } from "../nutrition/types";
import { MEAL_SYSTEM } from "./prompts";
import type { ImageInput } from "./providers";
import { runStructured } from "./run";
import { mealAnalysisSchema, type MealAnalysis } from "./schemas";

export interface LogContext {
  client_request_id: string;
  local_date: string;
  time?: string;
  meal_type?: MealType;
}

export type MealFlowResult =
  | { status: "logged"; entry: FoodEntry; duplicate: boolean }
  | { status: "no_food"; message: string; questions: string[] };

/** Return an existing entry for this client_request_id (duplicate submission). */
export async function existingByRequest(supabase: SupabaseClient, requestId: string): Promise<FoodEntry | null> {
  const { data } = await supabase.from("food_entries").select("id").eq("client_request_id", requestId).is("deleted_at", null).maybeSingle();
  return data ? getEntry(supabase, data.id) : null;
}

const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

/** Download user-owned images from private storage for AI analysis. */
export async function loadUserImages(supabase: SupabaseClient, userId: string, bucket: string, paths: string[], sizes: Record<string, number> = {}): Promise<ImageInput[]> {
  const out: ImageInput[] = [];
  for (const p of paths) {
    if (!p.startsWith(`${userId}/`) || p.includes("..")) throw new HttpError(403, "forbidden", "Invalid photo reference.");
    const { data, error } = await supabase.storage.from(bucket).download(p);
    if (error || !data) throw new HttpError(400, "photo_missing", "We couldn't read that photo. Please retake it.");
    if (data.size > 5 * 1024 * 1024) throw new HttpError(413, "too_large", "Photo is too large.");
    sizes[p] = data.size;
    const type = ALLOWED_TYPES.has(data.type) ? (data.type as ImageInput["mediaType"]) : "image/jpeg";
    out.push({ base64: Buffer.from(await data.arrayBuffer()).toString("base64"), mediaType: type });
  }
  return out;
}

interface MealArgs {
  supabase: SupabaseClient;
  profile: Profile;
  feature: "photo" | "text";
  description?: string | null;
  images?: ImageInput[];
  scanId?: string;
}

const hasFood = (d: MealAnalysis) => d.contains_food && d.ingredients.length > 0;

/** The AI step on its own: what's in the photo or description. Saves nothing. */
export async function estimateMeal({ supabase, profile, feature, description, images, scanId }: MealArgs): Promise<MealAnalysis> {
  const memory = await foodMemoryContext(supabase, profile);
  const parts: string[] = [];
  if (images?.length) {
    parts.push(images.length > 1 ? `${images.length} photos of the SAME meal from different angles.` : "Photo of a meal.");
  }
  if (description?.trim()) parts.push(`User description: """${description.trim().slice(0, 1500)}"""`);
  if (memory) parts.push(memory);
  parts.push(`Units preference: ${profile.units}.`);

  const { data } = await runStructured({
    feature,
    userId: profile.id,
    system: MEAL_SYSTEM,
    turns: [{ role: "user", content: parts.join("\n\n") }],
    images,
    schema: mealAnalysisSchema,
    schemaName: "meal_analysis",
    scanId,
    useful: hasFood,
  });
  return data;
}

/** Turn an AI answer into a logged meal. Safe to repeat: the request id allows only one. */
export async function logEstimate(args: {
  supabase: SupabaseClient;
  profile: Profile;
  requestId: string;
  time: ReturnType<typeof resolveLogTime>;
  method: LogMethod;
  description?: string | null;
  data: MealAnalysis;
  photoPaths?: string[];
  photoSizes?: Record<string, number>;
}): Promise<MealFlowResult> {
  const { supabase, profile, data } = args;
  if (!hasFood(data)) {
    return {
      status: "no_food",
      message: args.photoPaths?.length ? "We couldn't spot any food in this photo." : "We couldn't identify food in that description.",
      questions: data.clarification_questions,
    };
  }

  let ingredients = await enrichWithReference(aiToIngredients(data));
  const name = data.meal_name || "Meal";

  // Personal accuracy: start from this user's corrected numbers for similar meals.
  const rawCalories = ingredients.reduce((sum, i) => sum + (i.calories ?? 0), 0);
  const history = await aiEstimateHistory(supabase).catch(() => []);
  const adjustment = profile.preferences?.learnFromCorrections === false || rawCalories <= 0 ? null : personalAdjustment(name, history);
  if (adjustment) ingredients = scaleIngredients(ingredients, adjustment.factor);
  const score = finalConfidence(data.confidence_score, similarCount(name, history), Boolean(adjustment));

  const res = await saveNewEntry(supabase, {
    client_request_id: args.requestId,
    name,
    description: data.description || args.description || null,
    time: args.time,
    method: args.method,
    confidence: confidenceLabel(score),
    ai_meta: {
      ...metaFrom(data),
      confidence_score: score,
      confidence_reason: data.confidence_reason,
      ai_calories: rawCalories > 0 ? Math.round(rawCalories) : null,
      personal_adjustment: adjustment,
    },
    ingredients,
  });
  // Also when the meal was already there: an earlier attempt may have stopped before the photo was linked.
  if (args.photoPaths?.length) await attachPhotos(supabase, profile.id, res.id, args.photoPaths, args.photoSizes);
  if (!res.duplicate && data.suggested_preferences.length && profile.preferences?.personalization !== false) {
    await saveSuggestedPreferences(supabase, profile.id, data.suggested_preferences).catch(() => undefined);
  }
  return { status: "logged", entry: await getEntry(supabase, res.id), duplicate: res.duplicate };
}

export async function analyzeAndLog(args: Omit<MealArgs, "scanId"> & { ctx: LogContext; method: LogMethod; photoPaths?: string[]; photoSizes?: Record<string, number> }): Promise<MealFlowResult> {
  const dup = await existingByRequest(args.supabase, args.ctx.client_request_id);
  if (dup) return { status: "logged", entry: dup, duplicate: true };
  const data = await estimateMeal(args);
  return logEstimate({
    ...args,
    data,
    requestId: args.ctx.client_request_id,
    time: resolveLogTime(args.profile, args.ctx.local_date, args.ctx.time, args.ctx.meal_type),
  });
}

export const confidenceLabel = (score: number) => (score >= 8 ? "high" : score >= 5 ? "medium" : "low");

export function metaFrom(d: MealAnalysis) {
  return {
    assumptions: d.assumptions,
    uncertainties: d.uncertainties,
    questions: d.clarification_questions,
    brand: d.brand,
    portion_note: d.portion_note,
    suggested_preferences: d.suggested_preferences,
  };
}
