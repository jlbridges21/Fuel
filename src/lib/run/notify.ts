import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { addDaysIso } from "../dates";

/**
 * Fuel Run reminders are only sent when relevant (a workout is actually
 * scheduled, a review exists, …). Messages never shame missed workouts.
 */
export async function runReminderRelevant(admin: SupabaseClient, userId: string, kind: string, localDate: string): Promise<boolean> {
  const { data: plan } = await admin.from("training_plans").select("id, status").eq("user_id", userId).in("status", ["active", "paused"]).maybeSingle();
  if (kind === "run_checkin") {
    const { data: pause } = await admin.from("training_pauses").select("end_date").eq("user_id", userId).eq("status", "active").maybeSingle();
    if (pause?.end_date === localDate) return true; // scheduled return from a pause/vacation
    if (!plan || plan.status !== "active") return false;
    const { count } = await admin.from("scheduled_workouts").select("id", { count: "exact", head: true }).eq("plan_id", plan.id).eq("scheduled_date", addDaysIso(localDate, -1)).in("status", ["scheduled", "missed"]).eq("kind", "run");
    return (count ?? 0) > 0;
  }
  if (!plan || plan.status !== "active") return false;
  const ws = (date: string) => admin.from("scheduled_workouts").select("id, kind, type", { count: "exact" }).eq("plan_id", plan.id).eq("scheduled_date", date).eq("status", "scheduled").eq("suspended", false);
  switch (kind) {
    case "run_workout": {
      const { data } = await ws(localDate);
      return (data ?? []).some((w) => w.kind === "run" || w.kind === "race");
    }
    case "run_long": {
      const { data } = await ws(addDaysIso(localDate, 1));
      return (data ?? []).some((w) => String(w.type).startsWith("long"));
    }
    case "run_strength": {
      const { data } = await ws(localDate);
      return (data ?? []).some((w) => w.kind === "strength");
    }
    case "run_race": {
      const { data } = await admin.from("races").select("id").eq("user_id", userId).eq("status", "upcoming").gte("race_date", localDate).lte("race_date", addDaysIso(localDate, 7)).limit(1);
      return Boolean(data?.length);
    }
    case "run_adjustment": {
      const { count } = await admin.from("training_adjustments").select("id", { count: "exact", head: true }).eq("plan_id", plan.id).eq("status", "proposed");
      return (count ?? 0) > 0;
    }
    case "run_weekly":
      return true;
  }
  return false;
}
