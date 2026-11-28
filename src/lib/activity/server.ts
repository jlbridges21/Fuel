import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Latest body weight for estimates: newest non-excluded weigh-in, else onboarding weight. Never invented.
 * Pass `userId` when using the service-role client (it bypasses RLS).
 */
export async function bodyWeightForEstimates(supabase: SupabaseClient, userId?: string): Promise<{ kg: number | null; source: "weigh_in" | "onboarding" | null; date: string | null }> {
  let wq = supabase.from("weight_entries").select("weight_kg, local_date").eq("excluded", false);
  if (userId) wq = wq.eq("user_id", userId);
  const { data: w } = await wq.order("measured_at", { ascending: false }).limit(1).maybeSingle();
  if (w) return { kg: Number(w.weight_kg), source: "weigh_in", date: w.local_date };
  let hq = supabase.from("user_health_profiles").select("starting_weight_kg, updated_at");
  if (userId) hq = hq.eq("user_id", userId);
  const { data: h } = await hq.maybeSingle();
  if (h?.starting_weight_kg) return { kg: Number(h.starting_weight_kg), source: "onboarding", date: String(h.updated_at).slice(0, 10) };
  return { kg: null, source: null, date: null };
}
