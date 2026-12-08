import { check, handler, HttpError, ok, parseJson, requireRunUser } from "@/lib/api";
import { addDaysIso, todayIn } from "@/lib/dates";
import { estimateFitness, predictRace, targetOptions, type Benchmark } from "@/lib/run/performance";
import { checkFeasibility, generatePlan, PlanError, type RaceInput } from "@/lib/run/plan";
import { onboardingSchema } from "@/lib/run/profile";
import { ageOf, assessFrom, planInputFromOnboarding, savePlan } from "@/lib/run/server";
import type { Ability } from "@/lib/run/workouts";

export const maxDuration = 30;

/**
 * Finish onboarding (or build a new plan from updated answers): saves the
 * runner profile, benchmarks and races, then generates a validated plan.
 * Deterministic — works when AI is unavailable.
 */
export const POST = handler(async (req: Request) => {
  const { profile, supabase } = await requireRunUser();
  const o = await parseJson(req, onboardingSchema, 100_000);
  const today = todayIn(profile.timezone);
  const { data: health } = await supabase.from("user_health_profiles").select("birth_date").maybeSingle();
  const age = ageOf(health?.birth_date, today);

  // Benchmarks from onboarding replace earlier onboarding benchmarks (others are kept).
  check(await supabase.from("runner_benchmarks").delete().eq("user_id", profile.id).eq("source", "onboarding"));
  if (o.benchmarks.length) check(await supabase.from("runner_benchmarks").insert(o.benchmarks.map((b) => ({ ...b, user_id: profile.id, source: "onboarding" }))));
  const { data: allBench } = await supabase.from("runner_benchmarks").select("distance_km, duration_s, performed_on, effort");
  const fitness = estimateFitness((allBench ?? []).map((b) => ({ distance_km: Number(b.distance_km), duration_s: Number(b.duration_s), performed_on: b.performed_on, effort: b.effort })) as Benchmark[], today, { easyPace: o.baseline.easyPace ?? null, interruptedWeeks: o.baseline.weeksOff ?? 0 });
  const assessment = assessFrom(o, fitness.index, age, profile.units);
  const ability = (o.abilityOverride ?? assessment.ability) as Ability;

  check(
    await supabase.from("runner_profiles").upsert(
      {
        user_id: profile.id,
        onboarding_status: "completed",
        onboarding: { step: 0, answers: o },
        experience: o.experience,
        ability,
        assessment: { reasons: assessment.reasons, score: assessment.score, returning: assessment.returning, suggested: assessment.ability, corrected: Boolean(o.abilityOverride && o.abilityOverride !== assessment.ability) },
        assessment_version: assessment.version,
        baseline: o.baseline,
        availability: o.availability,
        preferences: o.preferences,
        heart_rate: o.heartRate,
        health_notes: o.health,
        strength: o.strength,
        fitness: { index: fitness.index, confidence: fitness.confidence, note: fitness.basis.note, updated_at: new Date().toISOString() },
      },
      { onConflict: "user_id" },
    ),
  );
  await supabase.from("runner_fitness_estimates").insert({ user_id: profile.id, index_value: fitness.index, confidence: fitness.confidence, basis: fitness.basis, reason: "Onboarding assessment", method_version: "perf-1" });

  // Races (reuse an identical existing race rather than duplicating it)
  const upsertRace = async (r: NonNullable<typeof o.race>, priority: "A" | "B" | "C", target: number | null) => {
    const { data: existing } = await supabase.from("races").select("id").eq("name", r.name).eq("race_date", r.race_date).maybeSingle();
    const row = { user_id: profile.id, name: r.name, race_date: r.race_date, distance_km: r.distance_km, distance_key: r.distance_key ?? null, priority, race_effort: r.race_effort, target_time_s: target, terrain: r.terrain ?? null, elevation_gain_m: r.elevation_gain_m ?? null, location: r.location ?? null, notes: r.notes ?? null, status: "upcoming" };
    if (existing) return (check(await supabase.from("races").update(row).eq("id", existing.id).select("id").single()) as { id: string }).id;
    return (check(await supabase.from("races").insert(row).select("id").single()) as { id: string }).id;
  };

  let race: RaceInput | null = null;
  let raceId: string | null = null;
  if (o.goal === "race") {
    if (!o.race) throw new HttpError(400, "race_required", "Add your race details.");
    const start = o.startDate && o.startDate >= today ? o.startDate : today;
    const feas = checkFeasibility({ ability, weeklyKm: o.baseline.weeklyKm, longestKm: o.baseline.longestKm, returning: assessment.returning, startDate: start, limitations: null }, { date: o.race.race_date, distanceKm: o.race.distance_km });
    let target: number | null = o.targetChoice === "custom" ? o.race.target_time_s ?? null : null;
    if (fitness.index && o.targetChoice !== "custom" && o.targetChoice !== "finish") {
      const p = predictRace(fitness.index, o.race.distance_km, { weeklyKm: o.baseline.weeklyKm, longestKm: o.baseline.longestKm, confidence: fitness.confidence, benchmarkKm: fitness.basis.benchmark?.distance_km ?? null });
      if ("time" in p) target = targetOptions(p, ability, feas.weeks)[o.targetChoice];
    }
    raceId = await upsertRace(o.race, "A", target);
    race = { id: raceId, name: o.race.name, date: o.race.race_date, distanceKm: o.race.distance_km, distanceKey: o.race.distance_key, targetTimeS: target, terrain: o.race.terrain ?? null };
  }
  const secondary: RaceInput[] = [];
  for (const r of o.secondaryRaces) {
    const pr = r.priority === "A" ? "B" : r.priority;
    const id = await upsertRace(r, pr, r.target_time_s ?? null);
    secondary.push({ id, name: r.name, date: r.race_date, distanceKm: r.distance_km, priority: pr, effort: r.race_effort });
  }

  // Already trained today (e.g. building a new plan mid-day)? Start tomorrow so today isn't scheduled twice.
  const { count: doneToday } = await supabase.from("workout_results").select("id", { count: "exact", head: true }).eq("local_date", today);
  const planToday = doneToday && (!o.startDate || o.startDate <= today) ? addDaysIso(today, 1) : today;
  try {
    const draft = generatePlan(planInputFromOnboarding(o, ability, assessment.returning, fitness.index, planToday, age, race, secondary));
    const planId = await savePlan(supabase, profile, draft, raceId, { onboarding: o, ability, fitnessIndex: fitness.index, generatedOn: today });
    for (const s of secondary) await supabase.from("races").update({ plan_id: planId }).eq("id", s.id!);
    return ok({ plan_id: planId, title: draft.title, weeks: draft.weeks.length, notes: draft.summary.notes, warnings: draft.issues.filter((i) => i.severity === "warning").map((i) => i.message) });
  } catch (e) {
    if (e instanceof PlanError) return Response.json({ error: e.message, code: `plan_${e.code}`, detail: e.code === "infeasible" ? e.detail : null }, { status: 422 });
    throw e;
  }
});
