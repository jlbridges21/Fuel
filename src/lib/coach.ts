import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Profile } from "./api";
import { addDaysIso, todayIn, weekStartOf } from "./dates";
import { ENTRY_SELECT, hydrateEntries } from "./meals";
import { entryTotals, dailyTotals } from "./nutrition/calc";
import { targetsForDate } from "./nutrition/goals";
import { smoothWeights, summarizeDays, trendSlope } from "./nutrition/trends";
import { dayStats, normalizeGoals } from "./progress";
import { settingsForDate } from "./activity/adjust";
import { adjustmentFor, loadActivityContext, scoreRange } from "./health/context";
import { periodScore } from "./health-score";
import { weightStats } from "./weight";

const r = (v: number | null | undefined, d = 0) => (v === null || v === undefined ? null : Number(v.toFixed(d)));

/**
 * Compact, deterministic snapshot of the user's own data for the coach.
 * All numbers are computed here; the model only interprets them.
 */
export async function buildCoachContext(supabase: SupabaseClient, profile: Profile): Promise<string> {
  const today = todayIn(profile.timezone);
  const [goalsRes, healthRes, todayEntriesRes, recentRes, weightsRes, prefsRes, waterRes] = await Promise.all([
    supabase.from("nutrition_goals").select("*").order("effective_from"),
    supabase.from("user_health_profiles").select("goal, activity_level, target_weight_kg, dietary_preferences").maybeSingle(),
    supabase.from("food_entries").select(ENTRY_SELECT).eq("local_date", today).is("deleted_at", null).order("logged_at"),
    supabase.from("food_entries").select(ENTRY_SELECT).gte("local_date", addDaysIso(today, -6)).lt("local_date", today).is("deleted_at", null).order("logged_at", { ascending: false }).limit(25),
    supabase.from("weight_entries").select("weight_kg, local_date").eq("excluded", false).gte("local_date", addDaysIso(today, -60)).order("measured_at"),
    profile.preferences?.personalization === false
      ? Promise.resolve({ data: [] as Array<{ value: string }> })
      : supabase.from("user_food_preferences").select("value").eq("status", "active").limit(10),
    supabase.from("water_entries").select("amount_ml").eq("local_date", today),
  ]);

  const goals = normalizeGoals(goalsRes.data ?? []);
  const t = targetsForDate(goals, today);
  const todayEntries = await hydrateEntries(supabase, todayEntriesRes.data ?? []);
  const tot = dailyTotals(todayEntries);
  const water = (waterRes.data ?? []).reduce((s, w) => s + Number(w.amount_ml), 0);

  const thisWeekStart = weekStartOf(today);
  const [last30, thisWeek, lastWeek] = await Promise.all([
    dayStats(supabase, addDaysIso(today, -29), today, goals),
    dayStats(supabase, thisWeekStart, today, goals),
    dayStats(supabase, addDaysIso(thisWeekStart, -7), addDaysIso(thisWeekStart, -1), goals),
  ]);
  const s7 = summarizeDays(last30.slice(-7));
  const s30 = summarizeDays(last30);
  const sThis = summarizeDays(thisWeek);
  const sLast = summarizeDays(lastWeek);

  const recent = await hydrateEntries(supabase, recentRes.data ?? []);
  const freq = new Map<string, number>();
  for (const e of recent) freq.set(e.name, (freq.get(e.name) ?? 0) + 1);

  const weights = smoothWeights((weightsRes.data ?? []).map((w) => ({ date: w.local_date, weight_kg: Number(w.weight_kg) })));
  const slope = trendSlope(weights, 28);
  const unitsW = profile.units === "imperial" ? "lb" : "kg";
  const toW = (kg: number) => (profile.units === "imperial" ? kg * 2.20462 : kg);

  const summarize = (s: ReturnType<typeof summarizeDays>) => ({
    days_logged: `${s.loggedDays}/${s.days}`,
    avg_calories: r(s.avgCalories),
    avg_protein_g: r(s.avgProtein),
    avg_carbs_g: r(s.avgCarbs),
    avg_fat_g: r(s.avgFat),
    protein_goal_hit_days: s.proteinHitDays,
    calorie_within_10pct_share: s.calorieAdherence === null ? null : r(s.calorieAdherence * 100) + "%",
  });

  // Activity, adjusted targets, weight and Health Score (all deterministic).
  // Strava-derived data is never given to the AI (Strava API agreement §5.3).
  const actx = await loadActivityContext(supabase, addDaysIso(today, -13), today, { excludeStrava: true, profile });
  const adj = adjustmentFor(actx, today);
  const actSettings = settingsForDate(actx.settings, today);
  const importedToday = actx.imported.filter((r) => r.local_date === today);
  const workoutsToday = actx.workouts.filter((w) => w.local_date === today && w.status !== "cancelled");
  const last7Active = actx.imported.filter((r) => r.source === actSettings.primary_source && r.local_date > addDaysIso(today, -7) && r.active_kcal !== null);
  const allW = (weightsRes.data ?? []).map((w) => ({ local_date: w.local_date, weight_kg: Number(w.weight_kg) }));
  const w30 = weightStats(allW, addDaysIso(today, -29), today);
  const { days: scoreDays } = await scoreRange(supabase, profile, addDaysIso(today, -6), today, { goal: healthRes.data?.goal ?? null }, { excludeStrava: true });
  const todayScore = scoreDays.find((d) => d.date === today);
  const weekScore = periodScore(scoreDays);

  const data = {
    today,
    activity: {
      adjustment_mode: actSettings.mode,
      primary_source: actSettings.primary_source,
      base_calorie_goal: adj?.base.calories ?? null,
      activity_adjustment_kcal: adj?.total ?? 0,
      of_which_planned_provisional: adj?.planned ?? 0,
      adjusted_calorie_goal: adj?.adjusted.calories ?? null,
      adjusted_carbs_g: adj?.adjusted.carbs_g ?? null,
      adjusted_fat_g: adj?.adjusted.fat_g ?? null,
      training_macro_shift: adj?.fueling?.reasons ?? [],
      imported_today: importedToday.map((r) => ({ source: r.source, active_kcal: r.active_kcal, steps: r.steps, synced_at: r.synced_at })),
      workouts_today: workoutsToday.map((w) => `${w.status}: ${w.activity}${w.distance_km ? ` ${w.distance_km.toFixed(1)} km` : ""}${w.duration_min ? ` ${Math.round(w.duration_min)} min` : ""} ≈ ${w.calories ?? "?"} kcal (${w.source})`),
      avg_active_kcal_last_7_days: last7Active.length ? r(last7Active.reduce((s, x) => s + (x.active_kcal ?? 0), 0) / last7Active.length) : null,
      note: "Exercise calories are estimates. Adjustments never double count wearable and manual workouts. Workouts from some connected services aren't shared with the coach, so goals here can differ slightly from the app.",
    },
    weight_last_30_days: w30.days ? { change: w30.change === null ? null : `${r(toW(w30.change), 1)} ${unitsW}`, weekly_trend: w30.weeklyRate === null ? "insufficient data" : `${r(toW(w30.weeklyRate), 2)} ${unitsW}/week`, weigh_ins: w30.count } : "no weigh-ins",
    health_score: { today: todayScore?.overall ?? null, today_status: todayScore?.status ?? null, week_average: weekScore.score, week_days_scored: weekScore.days, today_components: todayScore?.components.map((c) => `${c.key}: ${c.score ?? c.status} — ${c.text}`) ?? [], note: "A behavioral consistency score vs. the user's own goals, not a medical assessment." },
    name: profile.display_name,
    units: profile.units,
    goal: healthRes.data?.goal ?? "not set",
    dietary_preferences: healthRes.data?.dietary_preferences ?? [],
    base_targets_today: t ? { calories: t.calories, protein_g: t.protein_g, carbs_g: t.carbs_g, fat_g: t.fat_g, fiber_g: t.fiber_g, water_ml: t.water_ml } : "no targets set",
    eaten_today: { calories: r(tot.calories), protein_g: r(tot.protein_g), carbs_g: r(tot.carbs_g), fat_g: r(tot.fat_g), fiber_g: r(tot.fiber_g), water_ml: r(water), incomplete_nutrients: tot.incomplete },
    remaining_today_vs_adjusted_targets: t
      ? { calories: r((adj?.adjusted.calories ?? t.calories) - (tot.calories ?? 0)), protein_g: r(t.protein_g - (tot.protein_g ?? 0)), carbs_g: r((adj?.adjusted.carbs_g ?? t.carbs_g) - (tot.carbs_g ?? 0)), fat_g: r((adj?.adjusted.fat_g ?? t.fat_g) - (tot.fat_g ?? 0)), water_ml: t.water_ml ? r(t.water_ml - water) : null }
      : null,
    meals_today: todayEntries.map((e) => {
      const x = entryTotals(e);
      return `${e.meal_type}: ${e.name} — ${r(x.calories)} cal, ${r(x.protein_g)}P/${r(x.carbs_g)}C/${r(x.fat_g)}F`;
    }),
    meals_previous_6_days: recent.slice(0, 15).map((e) => {
      const x = entryTotals(e);
      return `${e.local_date} ${e.name} — ${r(x.calories)} cal, ${r(x.protein_g)}g P`;
    }),
    most_frequent_recent_meals: [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([n, c]) => `${n} (${c}×)`),
    last_7_days: summarize(s7),
    last_30_days: summarize(s30),
    this_week_so_far: summarize(sThis),
    last_week: summarize(sLast),
    weight: weights.length
      ? {
          latest_trend: `${r(toW(weights[weights.length - 1].trend), 1)} ${unitsW}`,
          weekly_change: slope === null ? "insufficient data" : `${r(toW(slope * 7), 2)} ${unitsW}/week`,
          weigh_ins_last_60_days: weights.length,
          target: healthRes.data?.target_weight_kg ? `${r(toW(Number(healthRes.data.target_weight_kg)), 1)} ${unitsW}` : null,
        }
      : "no weigh-ins logged",
    food_memory: (prefsRes.data ?? []).map((p) => p.value),
    note: "Averages include only days with logged food. Calorie values are estimates.",
  };
  return JSON.stringify(data);
}
