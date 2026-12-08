import { z } from "zod";
import { check, handler, HttpError, ok, parseJson, requireRunUser } from "@/lib/api";
import { createResultFromActivity, evaluatePlan, getRunner } from "@/lib/run/server";

const schema = z.object({ activity_id: z.string().uuid(), workout_id: z.string().uuid().nullable().optional(), action: z.enum(["link", "unplanned", "ignore"]) });

/** Confirm or reject an uncertain match between an imported activity and a scheduled workout. */
export const POST = handler(async (req: Request) => {
  const { profile, supabase } = await requireRunUser();
  const b = await parseJson(req, schema);
  const a = check(await supabase.from("exercise_entries").select("id, local_date, logged_at, distance_km, duration_min, calories, source, retain_until").eq("id", b.activity_id).maybeSingle()) as { id: string; local_date: string; logged_at: string; distance_km: number | null; duration_min: number | null; calories: number | null; source: string; retain_until: string | null } | null;
  if (!a) throw new HttpError(404, "not_found", "Activity not found.");
  // Strava's API terms bar Strava data (and anything derived from it) from AI features, which Fuel Run uses.
  if (a.source === "strava") throw new HttpError(400, "strava_not_supported", "Strava workouts can't be used in Fuel Run. Log the run with a screenshot or by hand instead.");
  if (b.action === "ignore") {
    const runner = await getRunner(supabase);
    const ignored = [...new Set([...(((runner?.onboarding as { ignoredActivities?: string[] })?.ignoredActivities) ?? []), a.id])].slice(-200);
    check(await supabase.from("runner_profiles").update({ onboarding: { ...(runner?.onboarding ?? {}), ignoredActivities: ignored } }).eq("user_id", profile.id));
    return ok({ ignored: true });
  }
  if (b.action === "link" && !b.workout_id) throw new HttpError(400, "workout_required", "Choose the workout to link.");
  const id = await createResultFromActivity(supabase, profile, { ...a, distance_km: a.distance_km === null ? null : Number(a.distance_km), duration_min: a.duration_min === null ? null : Number(a.duration_min) }, b.action === "link" ? b.workout_id! : null);
  if (!id) throw new HttpError(409, "already_linked", "That activity is already linked.");
  const adjustments = await evaluatePlan(supabase, profile);
  return ok({ result_id: id, adjustments });
});
