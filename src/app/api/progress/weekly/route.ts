import { z } from "zod";
import { WEEKLY_SYSTEM } from "@/lib/ai/prompts";
import { runStructured } from "@/lib/ai/run";
import { weeklyNarrativeSchema } from "@/lib/ai/schemas";
import { check, handler, ok, parseJson, parseQuery, requireUser } from "@/lib/api";
import { addDaysIso, todayIn, weekStartOf } from "@/lib/dates";
import { smoothWeights, summarizeDays } from "@/lib/nutrition/trends";
import { dayStats, normalizeGoals } from "@/lib/progress";
import { scoreRange } from "@/lib/health/context";
import { periodScore } from "@/lib/health-score";
import { createAdminClient } from "@/lib/supabase/server";

export const maxDuration = 60;

/**
 * Weekly summary for the most recent completed week (or a given week).
 * Statistics are deterministic; the narrative is generated at most once per
 * week (cached) unless the user explicitly refreshes.
 */
async function build(req: Request, refresh: boolean, weekParam?: string) {
  const { profile, supabase } = await requireUser();
  const today = todayIn(profile.timezone);
  const lastCompleted = addDaysIso(weekStartOf(today), -7);
  const weekStart = weekParam ? weekStartOf(weekParam) : lastCompleted;
  if (weekStart > lastCompleted) return ok({ summary: null, reason: "week_not_complete" });
  const weekEnd = addDaysIso(weekStart, 6);

  const existing = await supabase.from("weekly_summaries").select("*").eq("week_start", weekStart).maybeSingle();
  if (existing.data && !refresh) return ok({ summary: existing.data, cached: true });

  const goals = normalizeGoals(check(await supabase.from("nutrition_goals").select("*").order("effective_from")) ?? []);
  const days = await dayStats(supabase, weekStart, weekEnd, goals);
  const s = summarizeDays(days);
  const w = check(await supabase.from("weight_entries").select("weight_kg, local_date").gte("local_date", addDaysIso(weekStart, -14)).lte("local_date", weekEnd).order("measured_at")) ?? [];
  const sm = smoothWeights(w.map((x: { weight_kg: number; local_date: string }) => ({ date: x.local_date, weight_kg: Number(x.weight_kg) })));
  const inWeek = sm.filter((p) => p.date >= weekStart);
  const weightChange = inWeek.length >= 2 ? inWeek[inWeek.length - 1].trend - inWeek[0].trend : null;

  const stats = {
    week_start: weekStart,
    week_end: weekEnd,
    logged_days: s.loggedDays,
    avg_calories: s.avgCalories,
    avg_protein_g: s.avgProtein,
    avg_carbs_g: s.avgCarbs,
    avg_fat_g: s.avgFat,
    avg_water_ml: s.avgWater,
    protein_target_days: s.proteinHitDays,
    calorie_adherence: s.calorieAdherence,
    protein_adherence: s.proteinAdherence,
    weight_trend_change_kg: weightChange,
    target_calories: days.find((d) => d.target_calories)?.target_calories ?? null,
    target_protein_g: days.find((d) => d.target_protein)?.target_protein ?? null,
    unlogged_dates: days.filter((d) => !d.logged).map((d) => d.date),
    ...(await activityWeek(supabase, profile, weekStart, weekEnd)),
  };

  let narrative: string | null = null;
  let aiGenerated = false;
  if (s.loggedDays >= 3) {
    try {
      const r = await runStructured({
        feature: "weekly_summary",
        userId: profile.id,
        system: WEEKLY_SYSTEM,
        turns: [{ role: "user", content: `Units: ${profile.units}. Stats (JSON): ${JSON.stringify(stats)}` }],
        schema: weeklyNarrativeSchema,
        schemaName: "weekly_summary",
      });
      narrative = [r.data.summary, ...r.data.suggestions.map((x) => `• ${x}`)].join("\n");
      aiGenerated = true;
    } catch {
      narrative = null; // stats still shown
    }
  }
  if (!narrative) {
    narrative =
      s.loggedDays === 0
        ? "No meals were logged this week."
        : `You logged food on ${s.loggedDays} of 7 days${s.avgCalories ? `, averaging ${Math.round(s.avgCalories).toLocaleString()} calories` : ""}${s.avgProtein ? ` and ${Math.round(s.avgProtein)}g protein` : ""} on those days.`;
  }

  // weekly_summaries is written with the service role (users can only read their own).
  const saved = check(
    await createAdminClient()
      .from("weekly_summaries")
      .upsert({ user_id: profile.id, week_start: weekStart, stats, narrative, ai_generated: aiGenerated }, { onConflict: "user_id,week_start" })
      .select("*")
      .single(),
  );
  return ok({ summary: saved, cached: false });
}

async function activityWeek(supabase: Awaited<ReturnType<typeof requireUser>>["supabase"], profile: Awaited<ReturnType<typeof requireUser>>["profile"], start: string, end: string) {
  const { data: h } = await supabase.from("user_health_profiles").select("goal").maybeSingle();
  // These stats feed the AI summary, so Strava-derived data is excluded (Strava API agreement §5.3).
  const { days, ctx } = await scoreRange(supabase, profile, start, end, { goal: h?.goal ?? null }, { excludeStrava: true });
  const ps = periodScore(days);
  const imported = ctx.imported.filter((r) => r.active_kcal !== null);
  const completed = ctx.workouts.filter((w) => w.status === "completed" && !w.matched_entry_id);
  const adjDays = days.filter((d) => d.adjustment && d.adjustment.total > 0);
  return {
    avg_active_kcal: imported.length ? Math.round(imported.reduce((s, r) => s + (r.active_kcal ?? 0), 0) / new Set(imported.map((r) => r.local_date)).size) : null,
    completed_workouts: completed.length,
    days_with_activity_adjustment: adjDays.length,
    avg_health_score: ps.score,
    health_score_days: ps.days,
  };
}

export const GET = handler(async (req: Request) => {
  const { week } = parseQuery(req.url, z.object({ week: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }));
  return build(req, false, week);
});

export const POST = handler(async (req: Request) => {
  const { week } = await parseJson(req, z.object({ week: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }));
  return build(req, true, week);
});
