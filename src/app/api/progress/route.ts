import { z } from "zod";
import { check, handler, ok, parseQuery, requireUser } from "@/lib/api";
import { addDaysIso, todayIn, weekStartOf } from "@/lib/dates";
import { targetsForDate, weeklyBudget } from "@/lib/nutrition/goals";
import { adaptiveRecommendation, loggingStreak, projectGoal, smoothWeights, summarizeDays } from "@/lib/nutrition/trends";
import { dayStats, normalizeGoals } from "@/lib/progress";
import { achievementRange } from "@/lib/health/context";

const RANGES = { "7": 7, "30": 30, "90": 90, all: 365 * 3 } as const;

export const GET = handler(async (req: Request) => {
  const { profile, supabase } = await requireUser();
  const q = parseQuery(
    req.url,
    z.object({
      range: z.enum(["7", "30", "90", "all", "custom"]).default("7"),
      from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    }),
  );
  const today = todayIn(profile.timezone);
  let end = today;
  let start: string;
  if (q.range === "custom" && q.from && q.to && q.from <= q.to) {
    start = q.from < addDaysIso(q.to, -1100) ? addDaysIso(q.to, -1100) : q.from;
    end = q.to;
  } else {
    const n = RANGES[(q.range === "custom" ? "7" : q.range) as keyof typeof RANGES];
    start = addDaysIso(today, -(n - 1));
  }

  const [goalsRes, healthRes, weightsRes, firstEntry, recRes] = await Promise.all([
    supabase.from("nutrition_goals").select("*").order("effective_from"),
    supabase.from("user_health_profiles").select("*").maybeSingle(),
    supabase.from("weight_entries").select("weight_kg, local_date, measured_at").order("measured_at").limit(3000),
    supabase.from("food_entries").select("local_date").is("deleted_at", null).order("local_date").limit(1).maybeSingle(),
    supabase.from("nutrition_recommendations").select("*").eq("status", "pending").maybeSingle(),
  ]);
  const goals = normalizeGoals(check(goalsRes) ?? []);
  if (q.range === "all" && firstEntry.data?.local_date && firstEntry.data.local_date > start) start = firstEntry.data.local_date;

  const days = await dayStats(supabase, start, end, goals);
  const summary = summarizeDays(days);
  const ach = Object.values(await achievementRange(supabase, profile, start, end));
  const goalDays = { met: ach.filter((a) => a === "met").length, assessed: ach.filter((a) => a === "met" || a === "missed").length };

  // Weights
  const weights = ((check(weightsRes) ?? []) as Array<{ weight_kg: number; local_date: string }>).map((w) => ({ date: w.local_date, weight_kg: Number(w.weight_kg) }));
  const smoothed = smoothWeights(weights);
  const health = healthRes.data;
  const target = health?.target_weight_kg ? Number(health.target_weight_kg) : null;
  const projection = projectGoal(smoothed, target);

  // Current week (Mon–Sun) for weekly budget
  const weekStart = weekStartOf(today);
  const weekDays = await dayStats(supabase, weekStart, addDaysIso(weekStart, 6), goals);
  const currentGoal = targetsForDate(goals, today);
  const budget = weeklyBudget(
    weekDays.map((d) => ({ date: d.date, calories: d.calories, target: d.target_calories, logged: d.logged })),
    today,
  );

  // Streak (last 400 days)
  const loggedRes = await supabase.from("food_entries").select("local_date").gte("local_date", addDaysIso(today, -400)).is("deleted_at", null).limit(5000);
  const streak = loggingStreak(new Set((loggedRes.data ?? []).map((r) => r.local_date)), today);

  // Adaptive recommendation (deterministic, needs explicit approval)
  let recommendation = recRes.data ?? null;
  const adaptiveOn = profile.preferences?.adaptiveRecommendations !== false;
  if (!recommendation && adaptiveOn && currentGoal) {
    const last35 = await dayStats(supabase, addDaysIso(today, -34), today, goals);
    const recentWeights = weights.filter((w) => w.date >= addDaysIso(today, -34));
    const rec = adaptiveRecommendation({
      goal: health?.goal ?? null,
      currentCalories: currentGoal.calories,
      smoothed: smoothWeights(recentWeights),
      weighIns: recentWeights.length,
      days: last35,
      rateKgPerWeek: health?.rate_kg_per_week ? Number(health.rate_kg_per_week) : null,
      sex: health?.sex ?? null,
    });
    if (rec) {
      // Don't re-suggest within 14 days of a dismissed/accepted recommendation.
      const { data: recent } = await supabase.from("nutrition_recommendations").select("id").gte("created_at", new Date(Date.now() - 14 * 86_400_000).toISOString()).limit(1);
      if (!recent?.length) {
        const ins = await supabase
          .from("nutrition_recommendations")
          .insert({ user_id: profile.id, current_value: rec.currentCalories, proposed_value: rec.proposedCalories, reason: rec.reason, period_start: rec.periodStart, period_end: rec.periodEnd })
          .select("*")
          .single();
        recommendation = ins.data ?? null;
      }
    }
  }

  return ok({
    start,
    end,
    today,
    days,
    summary,
    goalDays,
    weights: smoothed,
    rawWeightCount: weights.length,
    startWeight: weights[0]?.weight_kg ?? (health?.starting_weight_kg ? Number(health.starting_weight_kg) : null),
    targetWeight: target,
    projection,
    weekly: { enabled: Boolean(goals.length && goals[goals.length - 1].weekly_budget_enabled), weekStart, ...budget },
    streak,
    recommendation: adaptiveOn ? recommendation : null,
  });
});
