import { check, handler, ok, parseJson, requireRunUser } from "@/lib/api";
import { todayIn } from "@/lib/dates";
import { distanceLabel } from "@/lib/run/catalog";
import { predictFor, predictionContext } from "@/lib/run/predict-server";
import { raceInput } from "@/lib/run/profile";
import { integrateRace } from "@/lib/run/races-server";
import { currentPlan, getRunner } from "@/lib/run/server";

/** Races with deterministic finish-time estimates (ranges, with confidence). */
export const GET = handler(async () => {
  const { profile, supabase } = await requireRunUser();
  const today = todayIn(profile.timezone);
  const [races, runner, plan] = await Promise.all([check(await supabase.from("races").select("*").order("race_date", { ascending: true })), getRunner(supabase), currentPlan(supabase)]);
  const ctx = await predictionContext(supabase, runner, today);
  return ok({
    today,
    planRaceId: plan?.race_id ?? null,
    fitness: { index: ctx.index, confidence: ctx.confidence, weeklyKm: ctx.weeklyKm, longestKm: ctx.longestKm },
    races: (races ?? []).map((r: Record<string, unknown>) => ({ ...r, label: distanceLabel(Number(r.distance_km), r.distance_key as string | null), prediction: r.status === "upcoming" ? predictFor(ctx, Number(r.distance_km), r.terrain as string | null, r.elevation_gain_m as number | null) : null })),
  });
});

/** Add a race. Secondary (B/C) races inside the active plan are integrated with eased sessions around them. */
export const POST = handler(async (req: Request) => {
  const { profile, supabase } = await requireRunUser();
  const b = await parseJson(req, raceInput);
  const today = todayIn(profile.timezone);
  if (b.race_date < today) {
    // Past race: record it as a result/benchmark only.
    const race = check(await supabase.from("races").insert({ ...b, user_id: profile.id, status: "completed" }).select("*").single());
    return ok({ race, integrated: false });
  }
  const plan = await currentPlan(supabase);
  const priority = b.priority === "A" && plan?.race_id ? "B" : b.priority;
  const race = check(await supabase.from("races").insert({ ...b, priority, user_id: profile.id, status: "upcoming" }).select("*").single()) as { id: string; name: string; race_date: string; distance_km: number; priority: string; race_effort: "race" | "controlled" | "training" };
  let integration: Record<string, unknown> = { integrated: false };
  if (plan && priority !== "A") integration = await integrateRace(supabase, profile, plan, { ...race, distance_km: Number(race.distance_km) });
  return ok({ race, ...integration, needsPlan: priority === "A" && !plan });
});
