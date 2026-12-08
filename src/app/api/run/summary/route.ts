import { differenceInCalendarDays, parseISO } from "date-fns";
import { handler, ok, requireRunUser } from "@/lib/api";
import { todayIn } from "@/lib/dates";

/** Lightweight cross-app summary for the Fuel dashboard (no evaluation, no AI). */
export const GET = handler(async () => {
  const { profile, supabase } = await requireRunUser();
  const { data: runner } = await supabase.from("runner_profiles").select("onboarding_status").maybeSingle();
  if (runner?.onboarding_status !== "completed") return ok({ active: false });
  const today = todayIn(profile.timezone);
  const { data: plan } = await supabase.from("training_plans").select("id, title, status, race_id, end_date").in("status", ["active", "paused"]).maybeSingle();
  if (!plan) return ok({ active: false, onboarded: true });
  const [{ data: ws }, { data: race }] = await Promise.all([
    supabase.from("scheduled_workouts").select("id, kind, type, title, planned_distance_km, planned_duration_min, status, suspended").eq("plan_id", plan.id).eq("scheduled_date", today).neq("status", "cancelled"),
    plan.race_id ? supabase.from("races").select("name, race_date").eq("id", plan.race_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  return ok({ active: true, paused: plan.status === "paused", today: ws ?? [], race: race ? { name: race.name, daysUntil: differenceInCalendarDays(parseISO(race.race_date), parseISO(today)) } : null });
});
