import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/** Latest body weight for estimates: newest non-excluded weigh-in, else onboarding weight. Never invented. */
export async function bodyWeightForEstimates(supabase: SupabaseClient): Promise<{ kg: number | null; source: "weigh_in" | "onboarding" | null; date: string | null }> {
  const { data: w } = await supabase.from("weight_entries").select("weight_kg, local_date").eq("excluded", false).order("measured_at", { ascending: false }).limit(1).maybeSingle();
  if (w) return { kg: Number(w.weight_kg), source: "weigh_in", date: w.local_date };
  const { data: h } = await supabase.from("user_health_profiles").select("starting_weight_kg, updated_at").maybeSingle();
  if (h?.starting_weight_kg) return { kg: Number(h.starting_weight_kg), source: "onboarding", date: String(h.updated_at).slice(0, 10) };
  return { kg: null, source: null, date: null };
}
