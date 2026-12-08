import { z } from "zod";
import { check, handler, ok, parseJson, requireRunUser } from "@/lib/api";
import { bodyWeightForEstimates } from "@/lib/activity/server";
import { todayIn } from "@/lib/dates";
import { ABILITY_INFO } from "@/lib/run/catalog";
import { currentIntensity, recentRunningFromFuel } from "@/lib/run/context";
import { availabilitySchema, baselineSchema, healthNotesSchema, heartRateSchema, preferencesSchema, strengthSchema } from "@/lib/run/profile";
import { ageOf, currentPlan, getRunner } from "@/lib/run/server";

/** Runner profile, derived paces/zones and an activity-based pre-fill for onboarding. */
export const GET = handler(async () => {
  const { profile, supabase } = await requireRunUser();
  const today = todayIn(profile.timezone);
  const [runner, health, plan, bw, recent, fitnessHistory] = await Promise.all([
    getRunner(supabase),
    supabase.from("user_health_profiles").select("birth_date, sex, height_cm").maybeSingle(),
    currentPlan(supabase),
    bodyWeightForEstimates(supabase),
    recentRunningFromFuel(supabase, today).catch(() => null),
    supabase.from("runner_fitness_estimates").select("index_value, confidence, reason, created_at").order("created_at", { ascending: false }).limit(5),
  ]);
  const age = ageOf(health.data?.birth_date, today);
  return ok({
    today,
    // Never expose the calendar token hash; only whether a subscription link exists.
    runner: runner ? { ...runner, calendar_token_hash: runner && (runner as unknown as { calendar_token_hash?: string | null }).calendar_token_hash ? "active" : null } : null,
    ability: runner?.ability ? { key: runner.ability, ...ABILITY_INFO[runner.ability as keyof typeof ABILITY_INFO] } : null,
    intensity: currentIntensity(runner, age),
    age,
    bodyWeight: bw,
    recentFromFuel: recent,
    plan: plan ? { id: plan.id, title: plan.title, status: plan.status, start_date: plan.start_date, end_date: plan.end_date, goal_type: plan.goal_type } : null,
    fitnessHistory: fitnessHistory.data ?? [],
  });
});

const putSchema = z.object({
  onboarding: z.object({ step: z.number().int().min(0).max(40), answers: z.record(z.string(), z.unknown()) }).optional(),
  baseline: baselineSchema.partial().optional(),
  availability: availabilitySchema.partial().optional(),
  preferences: preferencesSchema.partial().optional(),
  heart_rate: heartRateSchema.optional(),
  health_notes: healthNotesSchema.partial().optional(),
  strength: strengthSchema.partial().optional(),
  ability: z.enum(["new", "developing", "recreational", "intermediate", "advanced", "competitive"]).optional(),
  ai_coaching: z.boolean().optional(),
  reset: z.boolean().optional(),
});

/**
 * Save onboarding progress or settings. Settings that shape the plan don't
 * silently rebuild it — the response says when a rebuild is worth offering.
 */
export const PUT = handler(async (req: Request) => {
  const { profile, supabase } = await requireRunUser();
  const b = await parseJson(req, putSchema, 100_000);
  const cur = await getRunner(supabase);
  if (b.reset) {
    check(await supabase.from("runner_profiles").delete().eq("user_id", profile.id));
    return ok({ runner: null });
  }
  const row: Record<string, unknown> = { user_id: profile.id };
  if (b.onboarding) {
    row.onboarding = { ...(cur?.onboarding ?? {}), ...b.onboarding };
    if (!cur || cur.onboarding_status === "not_started") row.onboarding_status = "in_progress";
  }
  const merge = (k: keyof typeof b, col: string) => {
    if (b[k] !== undefined) row[col] = { ...((cur as unknown as Record<string, object>)?.[col] ?? {}), ...(b[k] as object) };
  };
  merge("baseline", "baseline");
  merge("availability", "availability");
  merge("preferences", "preferences");
  merge("health_notes", "health_notes");
  merge("strength", "strength");
  if (b.heart_rate) row.heart_rate = b.heart_rate;
  if (b.ability) row.ability = b.ability;
  if (b.ability) row.assessment = { ...(cur?.assessment ?? {}), corrected: true };
  if (b.ai_coaching !== undefined) row.ai_coaching = b.ai_coaching;
  const runner = check(await supabase.from("runner_profiles").upsert(row, { onConflict: "user_id" }).select("*").single());
  const planShaping = Boolean(b.availability || b.strength || b.ability || (b.preferences && ["volume", "intensity", "durationWeeks", "prefersTime"].some((k) => k in b.preferences!)) || (b.health_notes && "avoid" in b.health_notes));
  const paceShaping = Boolean(b.preferences && "paceBias" in b.preferences);
  return ok({ runner, replanSuggested: planShaping && cur?.onboarding_status === "completed", paceUpdateSuggested: paceShaping && cur?.onboarding_status === "completed" });
});
