import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Profile } from "./api";
import { addDaysIso, todayIn, weekStartOf } from "./dates";
import { ENTRY_SELECT, hydrateEntries } from "./meals";
import { entryTotals, dailyTotals } from "./nutrition/calc";
import { targetsForDate } from "./nutrition/goals";
import { smoothWeights, summarizeDays, trendSlope } from "./nutrition/trends";
import { dayStats, normalizeGoals } from "./progress";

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
    supabase.from("weight_entries").select("weight_kg, local_date").gte("local_date", addDaysIso(today, -60)).order("measured_at"),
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

  const data = {
    today,
    name: profile.display_name,
    units: profile.units,
    goal: healthRes.data?.goal ?? "not set",
    dietary_preferences: healthRes.data?.dietary_preferences ?? [],
    targets_today: t ? { calories: t.calories, protein_g: t.protein_g, carbs_g: t.carbs_g, fat_g: t.fat_g, fiber_g: t.fiber_g, water_ml: t.water_ml } : "no targets set",
    eaten_today: { calories: r(tot.calories), protein_g: r(tot.protein_g), carbs_g: r(tot.carbs_g), fat_g: r(tot.fat_g), fiber_g: r(tot.fiber_g), water_ml: r(water), incomplete_nutrients: tot.incomplete },
    remaining_today: t
      ? { calories: r(t.calories - (tot.calories ?? 0)), protein_g: r(t.protein_g - (tot.protein_g ?? 0)), carbs_g: r(t.carbs_g - (tot.carbs_g ?? 0)), fat_g: r(t.fat_g - (tot.fat_g ?? 0)), water_ml: t.water_ml ? r(t.water_ml - water) : null }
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
