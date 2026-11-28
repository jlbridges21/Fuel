import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { HttpError, type Profile } from "../api";
import { aiToIngredients, attachPhotos, enrichWithReference, foodMemoryContext, getEntry, resolveLogTime, saveNewEntry, saveSuggestedPreferences } from "../meals";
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

export async function analyzeAndLog(args: {
  supabase: SupabaseClient;
  profile: Profile;
  ctx: LogContext;
  method: LogMethod;
  feature: "photo" | "text";
  description?: string;
  images?: ImageInput[];
  photoPaths?: string[];
  photoSizes?: Record<string, number>;
}): Promise<MealFlowResult> {
  const { supabase, profile, ctx } = args;
  const dup = await existingByRequest(supabase, ctx.client_request_id);
  if (dup) return { status: "logged", entry: dup, duplicate: true };

  const memory = await foodMemoryContext(supabase, profile);
  const parts: string[] = [];
  if (args.images?.length) {
    parts.push(args.images.length > 1 ? `${args.images.length} photos of the SAME meal from different angles.` : "Photo of a meal.");
  }
  if (args.description?.trim()) parts.push(`User description: """${args.description.trim().slice(0, 1500)}"""`);
  if (memory) parts.push(memory);
  parts.push(`Units preference: ${profile.units}.`);

  const { data } = await runStructured({
    feature: args.feature,
    userId: profile.id,
    system: MEAL_SYSTEM,
    turns: [{ role: "user", content: parts.join("\n\n") }],
    images: args.images,
    schema: mealAnalysisSchema,
    schemaName: "meal_analysis",
  });

  if (!data.contains_food || data.ingredients.length === 0) {
    return {
      status: "no_food",
      message: args.images?.length ? "We couldn't spot any food in this photo." : "We couldn't identify food in that description.",
      questions: data.clarification_questions,
    };
  }

  const ingredients = await enrichWithReference(aiToIngredients(data));
  const time = resolveLogTime(profile, ctx.local_date, ctx.time, ctx.meal_type);
  const res = await saveNewEntry(supabase, {
    client_request_id: ctx.client_request_id,
    name: data.meal_name || "Meal",
    description: data.description || args.description || null,
    time,
    method: args.method,
    confidence: data.confidence,
    ai_meta: metaFrom(data),
    ingredients,
  });
  if (args.photoPaths?.length && !res.duplicate) await attachPhotos(supabase, profile.id, res.id, args.photoPaths, args.photoSizes);
  if (data.suggested_preferences.length && profile.preferences?.personalization !== false) {
    await saveSuggestedPreferences(supabase, profile.id, data.suggested_preferences).catch(() => undefined);
  }
  return { status: "logged", entry: await getEntry(supabase, res.id), duplicate: res.duplicate };
}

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
