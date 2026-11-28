import { z } from "zod";
import { check, handler, isoDate, ok, parseQuery, requireUser } from "@/lib/api";
import { addDaysIso, todayIn } from "@/lib/dates";
import { ENTRY_SELECT, hydrateEntries } from "@/lib/meals";
import { loggingStreak } from "@/lib/nutrition/trends";

/** Everything the Home dashboard needs for one date, in one request. */
export const GET = handler(async (req: Request) => {
  const { profile, supabase } = await requireUser();
  const { date } = parseQuery(req.url, z.object({ date: isoDate }));
  const today = todayIn(profile.timezone);

  const [entries, water, exercise, status, logged] = await Promise.all([
    supabase.from("food_entries").select(ENTRY_SELECT).eq("local_date", date).is("deleted_at", null).order("logged_at"),
    supabase.from("water_entries").select("*").eq("local_date", date).order("logged_at"),
    supabase.from("exercise_entries").select("*").eq("local_date", date).order("logged_at"),
    supabase.from("daily_log_status").select("completed").eq("local_date", date).maybeSingle(),
    supabase
      .from("food_entries")
      .select("local_date")
      .gte("local_date", addDaysIso(today, -400))
      .is("deleted_at", null)
      .limit(5000),
  ]);

  const loggedDates = new Set((check(logged) ?? []).map((r: { local_date: string }) => r.local_date));
  return ok({
    date,
    today,
    entries: await hydrateEntries(supabase, check(entries) ?? []),
    water: (check(water) ?? []).map((w: { amount_ml: number }) => ({ ...w, amount_ml: Number(w.amount_ml) })),
    exercise: check(exercise) ?? [],
    completed: Boolean(status.data?.completed),
    loggedDates: [...loggedDates].filter((d) => d >= addDaysIso(date, -21) && d <= addDaysIso(date, 21)),
    streak: loggingStreak(loggedDates, today),
  });
});
