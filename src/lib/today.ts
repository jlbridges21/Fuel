import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Profile } from "./api";
import { todayIn } from "./dates";
import { adjustmentFor, loadActivityContext } from "./health/context";
import { targetsForDate } from "./nutrition/goals";
import type { TodayNumbers } from "./today-types";

/** The handful of numbers shown by widgets and read out by Siri: the same ones Home shows. */
export async function todayNumbers(supabase: SupabaseClient, profile: Profile): Promise<TodayNumbers> {
  const date = todayIn(profile.timezone);
  const [totals, water, ctx] = await Promise.all([
    supabase.from("food_entry_totals").select("calories, protein_g").eq("local_date", date).limit(500),
    supabase.from("water_entries").select("amount_ml").eq("local_date", date).limit(500),
    loadActivityContext(supabase, date, date, { profile }),
  ]);
  if (totals.error) throw totals.error;
  const base = targetsForDate(ctx.goals, date);
  const target = adjustmentFor(ctx, date)?.adjusted ?? base;
  const sum = (k: "calories" | "protein_g") => Math.round((totals.data ?? []).reduce((s, r) => s + Number(r[k] ?? 0), 0));
  return {
    date,
    timezone: profile.timezone,
    units: profile.units,
    calories: sum("calories"),
    calorieTarget: target?.calories ? Math.round(Number(target.calories)) : null,
    /** Tomorrow starts from the plain goal: exercise added to today doesn't carry over. */
    baseCalorieTarget: base?.calories ? Math.round(Number(base.calories)) : null,
    protein: sum("protein_g"),
    proteinTarget: target?.protein_g ? Math.round(Number(target.protein_g)) : null,
    waterMl: Math.round((water.data ?? []).reduce((s, w) => s + Number(w.amount_ml), 0)),
  };
}
