import { handler, ok, parseJson, requireRunUser } from "@/lib/api";
import { todayIn } from "@/lib/dates";
import { ABILITY_INFO, distanceLabel } from "@/lib/run/catalog";
import { estimateFitness, predictRace, targetOptions, type Benchmark } from "@/lib/run/performance";
import { checkFeasibility, generatePlan, PlanError, type RaceInput } from "@/lib/run/plan";
import { onboardingSchema } from "@/lib/run/profile";
import { ageOf, assessFrom, planInputFromOnboarding } from "@/lib/run/server";
import type { Ability } from "@/lib/run/workouts";

/**
 * Deterministic preview while onboarding: ability assessment, fitness estimate,
 * race feasibility, finish-time range with target options, and a plan outline.
 * Nothing is saved and no AI is used.
 */
export const POST = handler(async (req: Request) => {
  const { profile, supabase } = await requireRunUser();
  const o = await parseJson(req, onboardingSchema, 100_000);
  const today = todayIn(profile.timezone);
  const { data: health } = await supabase.from("user_health_profiles").select("birth_date").maybeSingle();
  const age = ageOf(health?.birth_date, today);
  const fitness = estimateFitness(o.benchmarks as Benchmark[], today, { easyPace: o.baseline.easyPace ?? null, interruptedWeeks: o.baseline.weeksOff ?? 0 });
  const assessment = assessFrom(o, fitness.index, age, profile.units);
  const ability = (o.abilityOverride ?? assessment.ability) as Ability;

  const raceKm = o.goal === "race" ? o.race?.distance_km ?? null : o.goal === "custom" ? o.custom?.distanceKm ?? null : null;
  const raceDate = o.goal === "race" ? o.race?.race_date ?? null : o.custom?.date ?? null;
  const start = o.startDate && o.startDate >= today ? o.startDate : today;
  const feasibility = raceKm && raceDate ? checkFeasibility({ ability, weeklyKm: o.baseline.weeklyKm, longestKm: o.baseline.longestKm, returning: assessment.returning, startDate: start, limitations: { painNow: o.health.pain === "affecting" } }, { date: raceDate, distanceKm: raceKm }) : null;

  let prediction = null;
  let targets = null;
  if (raceKm && fitness.index) {
    const p = predictRace(fitness.index, raceKm, { weeklyKm: o.baseline.weeklyKm, longestKm: o.baseline.longestKm, confidence: fitness.confidence, benchmarkKm: fitness.basis.benchmark?.distance_km ?? null, terrain: o.race?.terrain ?? null, elevationGainM: o.race?.elevation_gain_m ?? null });
    prediction = p;
    if ("time" in p && feasibility) targets = targetOptions(p, ability, feasibility.weeks);
  }

  let plan: null | { weeks: number; peakKm: number; startKm: number; peakLongKm: number; runsPerWeek: number; qualityPerWeek: number; phases: unknown; notes: string[]; title: string } = null;
  let planError: string | null = null;
  if (!feasibility || feasibility.status !== "blocked") {
    try {
      const race: RaceInput | null = o.goal === "race" && o.race ? { name: o.race.name, date: o.race.race_date, distanceKm: o.race.distance_km, distanceKey: o.race.distance_key, targetTimeS: o.race.target_time_s ?? null, terrain: o.race.terrain ?? null } : null;
      const secondary = o.secondaryRaces.map((r) => ({ name: r.name, date: r.race_date, distanceKm: r.distance_km, priority: r.priority === "A" ? ("B" as const) : r.priority, effort: r.race_effort }));
      const d = generatePlan(planInputFromOnboarding(o, ability, assessment.returning, fitness.index, today, age, race, secondary));
      plan = { weeks: d.weeks.length, peakKm: d.summary.peakKm, startKm: d.summary.startKm, peakLongKm: d.summary.peakLongKm, runsPerWeek: d.summary.runsPerWeek, qualityPerWeek: d.summary.qualityPerWeek, phases: d.summary.phases, notes: d.summary.notes, title: d.title };
    } catch (e) {
      planError = e instanceof PlanError ? e.message : "A plan couldn't be generated from these answers.";
    }
  }

  return ok({
    assessment: { ...assessment, ability, suggested: assessment.ability, ...ABILITY_INFO[ability] },
    fitness,
    feasibility,
    race: raceKm ? { km: raceKm, label: distanceLabel(raceKm, o.race?.distance_key) } : null,
    prediction,
    targets,
    plan,
    planError,
  });
});
