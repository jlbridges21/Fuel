import "server-only";
import { check, type AuthContext } from "./api";
import { todayIn } from "./dates";
import { goalForDate, type GoalRow } from "./nutrition/goals";
import {
  GOAL_HISTORY_RESTORABLE,
  goalSnapshotSchema,
  snapshotKey,
  type GoalHistoryReason,
  type GoalProfileSettings,
  type GoalSnapshot,
  type GoalTargets,
} from "./nutrition/goal-snapshot";

type Ctx = Pick<AuthContext, "profile" | "supabase">;

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

/** Read the user's saved targets + goal settings as they stand right now. */
export async function currentGoalSnapshot({ profile, supabase }: Ctx): Promise<GoalSnapshot | null> {
  const [goalsRes, healthRes, prefsRes] = await Promise.all([
    supabase.from("nutrition_goals").select("*").order("effective_from"),
    supabase.from("user_health_profiles").select("goal, activity_level, target_weight_kg").maybeSingle(),
    supabase.from("profiles").select("preferences").eq("id", profile.id).maybeSingle(),
  ]);
  const goals = (check(goalsRes) ?? []) as GoalRow[];
  const g = goalForDate(goals, todayIn(profile.timezone));
  if (!g) return null;
  const h = check(healthRes) as { goal: string | null; activity_level: string | null; target_weight_kg: unknown } | null;
  const prefs = ((check(prefsRes) as { preferences?: Record<string, unknown> } | null)?.preferences ?? profile.preferences) ?? {};
  const parsed = goalSnapshotSchema.safeParse({
    calories: Number(g.calories),
    protein_g: Number(g.protein_g),
    carbs_g: Number(g.carbs_g),
    fat_g: Number(g.fat_g),
    fiber_g: num(g.fiber_g),
    water_ml: num(g.water_ml),
    sugar_max_g: num(g.sugar_max_g),
    sat_fat_max_g: num(g.sat_fat_max_g),
    sodium_max_mg: num(g.sodium_max_mg),
    cholesterol_max_mg: num(g.cholesterol_max_mg),
    macro_mode: g.macro_mode,
    day_overrides: g.day_overrides ?? {},
    weekly_budget_enabled: g.weekly_budget_enabled,
    exercise_adjust_enabled: g.exercise_adjust_enabled,
    goal: h?.goal ?? null,
    activity_level: h?.activity_level ?? null,
    target_weight_kg: num(h?.target_weight_kg),
    adaptive_recommendations: prefs.adaptiveRecommendations !== false,
  });
  return parsed.success ? parsed.data : null;
}

/** Keep only the current version plus the restorable ones. */
async function trim({ profile, supabase }: Ctx) {
  const old = check(
    await supabase
      .from("goal_history")
      .select("id")
      .eq("user_id", profile.id)
      .order("created_at", { ascending: false })
      .range(GOAL_HISTORY_RESTORABLE + 1, GOAL_HISTORY_RESTORABLE + 200),
  ) as Array<{ id: string }> | null;
  if (old?.length) check(await supabase.from("goal_history").delete().in("id", old.map((r) => r.id)));
}

/**
 * History is a safety net: a failure here (e.g. the goal_history migration not
 * run yet) must never block saving targets.
 */
async function safely(label: string, fn: () => Promise<void>) {
  try {
    await fn();
  } catch (e) {
    console.error(`[goal-history] ${label} failed`, e instanceof Error ? e.message : e);
  }
}

/** Append a snapshot of the current saved state, unless it matches the latest one. */
export function recordGoalHistory(ctx: Ctx, reason: GoalHistoryReason) {
  return safely("record", () => recordUnsafe(ctx, reason));
}

async function recordUnsafe(ctx: Ctx, reason: GoalHistoryReason) {
  const snap = await currentGoalSnapshot(ctx);
  if (!snap) return;
  const latest = check(
    await ctx.supabase.from("goal_history").select("snapshot").eq("user_id", ctx.profile.id).order("created_at", { ascending: false }).limit(1),
  ) as Array<{ snapshot: unknown }> | null;
  const prev = latest?.[0] ? goalSnapshotSchema.safeParse(latest[0].snapshot) : null;
  if (prev?.success && snapshotKey(prev.data) === snapshotKey(snap)) return;
  check(await ctx.supabase.from("goal_history").insert({ user_id: ctx.profile.id, snapshot: snap, reason }));
  await trim(ctx);
}

/**
 * Call before changing targets. Users who saved targets before history existed
 * have no entries yet, so their current version is recorded first — otherwise
 * the very first change couldn't be undone.
 */
export function ensureGoalHistoryBaseline(ctx: Ctx) {
  return safely("baseline", async () => {
    const any = check(await ctx.supabase.from("goal_history").select("id").eq("user_id", ctx.profile.id).limit(1)) as unknown[] | null;
    if (!any?.length) await recordUnsafe(ctx, "previous");
  });
}

/** Write targets (effective today, or for all days) and, optionally, the goal settings shown alongside them. */
export async function applyGoalTargets(
  { profile, supabase }: Ctx,
  targets: GoalTargets & { source?: "calculated" | "manual" | "recommendation" },
  opts: { retroactive?: boolean; settings?: GoalProfileSettings } = {},
) {
  const { settings, retroactive = false } = opts;
  if (settings) {
    const { adaptive_recommendations, ...health } = settings;
    check(await supabase.from("user_health_profiles").upsert({ user_id: profile.id, ...health }, { onConflict: "user_id" }));
    const cur = check(await supabase.from("profiles").select("preferences").eq("id", profile.id).maybeSingle()) as { preferences?: Record<string, unknown> } | null;
    const preferences = { ...(cur?.preferences ?? profile.preferences ?? {}), adaptiveRecommendations: adaptive_recommendations };
    check(await supabase.from("profiles").update({ preferences }).eq("id", profile.id));
  }
  if (retroactive) check(await supabase.from("nutrition_goals").delete().eq("user_id", profile.id));
  const effective_from = retroactive ? "2000-01-01" : todayIn(profile.timezone);
  return check(
    await supabase
      .from("nutrition_goals")
      .upsert({ user_id: profile.id, effective_from, ...targets }, { onConflict: "user_id,effective_from" })
      .select("*")
      .single(),
  );
}
