import { addMonths, format, parseISO, subDays } from "date-fns";
import { z } from "zod";
import { dedupeImports, type WorkoutForAdjust } from "@/lib/activity/adjust";
import { handler, HttpError, isoDate, ok, parseQuery, requireRunUser } from "@/lib/api";
import { addDaysIso, todayIn } from "@/lib/dates";
import { adherence, aerobicTrend, easyPaceTrend, intervalAnalysis, trainingLoad, weeklySeries, weightedPace, type ResultRow } from "@/lib/run/analytics";
import { DISTANCES } from "@/lib/run/catalog";
import { predictFor, predictionContext } from "@/lib/run/predict-server";
import { currentPlan, getRunner } from "@/lib/run/server";
import { categoryOf, isHardType } from "@/lib/run/workout-model";

const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));

/**
 * Running analytics (deterministic). Combines Fuel Run results with running
 * activity already in Fuel that isn't linked to a workout, each session once.
 */
export const GET = handler(async (req: Request) => {
  const { profile, supabase } = await requireRunUser();
  const q = parseQuery(req.url, z.object({ range: z.enum(["1w", "1m", "3m", "6m", "1y", "all", "custom"]).default("3m"), from: isoDate.optional(), to: isoDate.optional() }));
  const today = todayIn(profile.timezone);
  const to = q.range === "custom" && q.to ? q.to : today;
  let from: string;
  switch (q.range) {
    case "1w": from = addDaysIso(today, -6); break;
    case "1m": from = format(subDays(addMonths(parseISO(today), -1), -1), "yyyy-MM-dd"); break;
    case "3m": from = format(addMonths(parseISO(today), -3), "yyyy-MM-dd"); break;
    case "6m": from = format(addMonths(parseISO(today), -6), "yyyy-MM-dd"); break;
    case "1y": from = format(addMonths(parseISO(today), -12), "yyyy-MM-dd"); break;
    case "all": from = "2000-01-01"; break;
    default:
      if (!q.from) throw new HttpError(400, "range", "Choose a start date.");
      from = q.from;
  }
  if (from > to) throw new HttpError(400, "range", "The start date is after the end date.");
  const loadFrom = from < addDaysIso(today, -28) ? from : addDaysIso(today, -28);

  const [resultsRes, entriesRes, plan, runner, recordsRes, racesRes] = await Promise.all([
    supabase.from("workout_results").select("id, workout_id, activity_id, local_date, activity_type, completion, distance_km, moving_s, elapsed_s, avg_hr, max_hr, source, provenance, workout_feedback(rpe, difficulty), scheduled_workouts(type, planned_distance_km)").gte("local_date", loadFrom).lte("local_date", to).order("local_date").limit(5000),
    supabase.from("exercise_entries").select("id, activity, status, source, excluded, matched_entry_id, local_date, logged_at, distance_km, duration_min, external_id, source_meta").eq("activity", "running").eq("status", "completed").eq("excluded", false).neq("source", "strava").gte("local_date", loadFrom).lte("local_date", to).limit(5000),
    currentPlan(supabase),
    getRunner(supabase),
    supabase.from("personal_records").select("*").order("achieved_on", { ascending: false }),
    supabase.from("races").select("id, name, race_date, distance_km, distance_key, status, result_time_s, target_time_s, priority").eq("status", "completed").order("race_date", { ascending: false }).limit(20),
  ]);

  const results = resultsRes.data ?? [];
  const linkedActs = new Set(results.map((r) => r.activity_id).filter(Boolean));
  const entries = (entriesRes.data ?? []).map((e) => ({ ...e, distance_km: n(e.distance_km), duration_min: n(e.duration_min), calories: null })) as Array<WorkoutForAdjust & { local_date: string; distance_km: number | null }>;
  const importIds = new Set(entries.filter((e) => e.source !== "manual").map((e) => e.id));
  const unlinked = [...dedupeImports(entries.filter((e) => e.source !== "manual")), ...entries.filter((e) => e.source === "manual" && !(e.matched_entry_id && importIds.has(e.matched_entry_id)))].filter((e) => !linkedActs.has(e.id) && !(e.matched_entry_id && linkedActs.has(e.matched_entry_id)) && !results.some((r) => r.activity_id && entries.find((x) => x.id === r.activity_id)?.matched_entry_id === e.id));

  const rows: ResultRow[] = [
    ...results.map((r) => {
      const fb = (Array.isArray(r.workout_feedback) ? r.workout_feedback[0] : r.workout_feedback) as { rpe: number | null; difficulty: number | null } | null;
      const sw = (Array.isArray(r.scheduled_workouts) ? r.scheduled_workouts[0] : r.scheduled_workouts) as { type: string } | null;
      return { id: r.id, local_date: r.local_date, activity_type: r.activity_type, completion: r.completion, distance_km: n(r.distance_km), moving_s: n(r.moving_s), elapsed_s: n(r.elapsed_s), avg_hr: r.avg_hr, source: r.source, workout_type: sw?.type ?? null, rpe: fb?.rpe ?? null, difficulty: fb?.difficulty ?? null, treadmill: Boolean((r.provenance as { treadmill?: boolean })?.treadmill) };
    }),
    ...unlinked.map((e) => ({ id: `fuel:${e.id}`, local_date: e.local_date, activity_type: "running", completion: "unplanned", distance_km: e.distance_km, moving_s: e.duration_min ? e.duration_min * 60 : null, source: e.source, workout_type: null, rpe: null, difficulty: null })),
  ];
  const inRange = rows.filter((r) => r.local_date >= from && r.local_date <= to);
  const runs = inRange.filter((r) => r.activity_type === "running");

  const { data: planned } = plan ? await supabase.from("scheduled_workouts").select("id, scheduled_date, kind, type, status, planned_distance_km, moved_from").eq("plan_id", plan.id).gte("scheduled_date", from < plan.start_date ? plan.start_date : from).lte("scheduled_date", to) : { data: [] };
  const plannedRows = (planned ?? []).map((p) => ({ ...p, planned_distance_km: n(p.planned_distance_km) }));
  const byWorkout = new Map(results.filter((r) => r.workout_id).map((r) => [r.workout_id as string, { distance_km: n(r.distance_km) }]));

  const totalKm = runs.reduce((s, r) => s + (r.distance_km ?? 0), 0);
  const totalS = runs.reduce((s, r) => s + (r.moving_s ?? 0), 0);
  // Average over the period actually covered by data (not empty weeks before the first run).
  const firstRun = runs.reduce<string | null>((m, r) => (m === null || r.local_date < m ? r.local_date : m), null);
  const effFrom = firstRun && firstRun > from ? firstRun : from;
  const days = Math.max(7, (Date.parse(to) - Date.parse(effFrom)) / 86_400_000 + 1);
  const longest = runs.reduce<ResultRow | null>((m, r) => ((r.distance_km ?? 0) > (m?.distance_km ?? 0) ? r : m), null);

  // Mileage by workout category
  const byCat: Record<string, number> = {};
  for (const r of runs) {
    const c = r.workout_type ? categoryOf(r.workout_type) : "unplanned";
    byCat[c] = Math.round(((byCat[c] ?? 0) + (r.distance_km ?? 0)) * 10) / 10;
  }
  // Daily & monthly series
  const daily: Record<string, number> = {};
  const monthly: Record<string, number> = {};
  for (const r of runs) {
    daily[r.local_date] = Math.round(((daily[r.local_date] ?? 0) + (r.distance_km ?? 0)) * 100) / 100;
    monthly[r.local_date.slice(0, 7)] = Math.round(((monthly[r.local_date.slice(0, 7)] ?? 0) + (r.distance_km ?? 0)) * 10) / 10;
  }

  const ctx = await predictionContext(supabase, runner, today);
  const predictions = ["5k", "10k", "half", "marathon"].map((k) => {
    const d = DISTANCES.find((x) => x.key === k)!;
    return { key: k, label: d.label, km: d.km, result: predictFor(ctx, d.km) };
  });
  const { data: fitnessHist } = await supabase.from("runner_fitness_estimates").select("index_value, confidence, reason, created_at").order("created_at", { ascending: false }).limit(10);
  const prevIndex = (fitnessHist ?? []).find((f) => f.index_value !== null && Number(f.index_value) !== ctx.index)?.index_value ?? null;

  const easy = easyPaceTrend(runs);
  const intervals = runs.filter((r) => r.workout_type && ["intervals", "intervals_time", "threshold", "race_pace", "tempo", "time_trial"].includes(r.workout_type) && r.distance_km && r.moving_s).map((r) => ({ date: r.local_date, type: r.workout_type, pace: Math.round(r.moving_s! / r.distance_km!), rpe: r.rpe }));
  const { data: splitRows } = await supabase.from("workout_splits").select("result_id, kind, distance_m, duration_s, completed").eq("kind", "rep").in("result_id", results.filter((r) => r.local_date >= from).map((r) => r.id).slice(0, 300));
  const repAnalysis = Object.values((splitRows ?? []).reduce<Record<string, Array<{ distance_m: number | null; duration_s: number | null; completed: boolean }>>>((m, s) => ((m[s.result_id] ??= []).push({ distance_m: n(s.distance_m), duration_s: n(s.duration_s), completed: s.completed }), m), {})).map((reps) => intervalAnalysis(reps)).filter(Boolean).slice(-10);

  const coverage = { total: runs.length, withHr: runs.filter((r) => r.avg_hr).length, withRpe: runs.filter((r) => r.rpe).length, sources: [...new Set(runs.map((r) => r.source ?? "manual"))] };

  return ok({
    range: { from, to, key: q.range },
    overview: {
      totalKm: Math.round(totalKm * 10) / 10,
      totalTimeS: Math.round(totalS),
      runs: runs.length,
      avgWeeklyKm: Math.round((totalKm / (days / 7)) * 10) / 10,
      longest: longest ? { km: longest.distance_km, date: longest.local_date } : null,
      avgPace: weightedPace(runs),
      hardSessions: runs.filter((r) => (r.workout_type && isHardType(r.workout_type)) || (r.rpe ?? 0) >= 7).length,
    },
    weekly: weeklySeries(rows, plannedRows, from, to),
    daily,
    monthly,
    byCategory: byCat,
    longRuns: runs.filter((r) => (r.workout_type ?? "").startsWith("long") || ((r.distance_km ?? 0) >= 12 && !r.workout_type)).map((r) => ({ date: r.local_date, km: r.distance_km, pace: r.distance_km && r.moving_s ? Math.round(r.moving_s / r.distance_km) : null })),
    easyPace: easy,
    aerobic: aerobicTrend(easy),
    intervals,
    repAnalysis,
    load: trainingLoad(rows, today),
    adherence: plan ? adherence(plannedRows, byWorkout, today) : null,
    predictions,
    fitness: { index: ctx.index, previous: prevIndex, confidence: ctx.confidence, history: fitnessHist ?? [] },
    records: recordsRes.data ?? [],
    races: racesRes.data ?? [],
    coverage,
    plan: plan ? { id: plan.id, title: plan.title } : null,
  });
});
