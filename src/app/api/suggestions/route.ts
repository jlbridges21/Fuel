import { handler, ok, requireUser } from "@/lib/api";
import { addDaysIso, localHourOf, todayIn } from "@/lib/dates";
import { suggestRepeats, type HistoryEntry } from "@/lib/nutrition/suggestions";
import type { MealType } from "@/lib/nutrition/types";

/** One-tap repeat suggestions for the current meal of the day (no AI). */
export const GET = handler(async () => {
  const { profile, supabase } = await requireUser();
  const today = todayIn(profile.timezone);
  const hour = localHourOf(new Date(), profile.timezone);
  const { data: rows } = await supabase
    .from("food_entries")
    .select("id, name, meal_type, local_date")
    .is("deleted_at", null)
    .gte("local_date", addDaysIso(today, -42))
    .lte("local_date", today)
    .order("logged_at", { ascending: true })
    .limit(800);
  const entries = rows ?? [];
  const { data: totals } = entries.length ? await supabase.from("food_entry_totals").select("entry_id, calories").in("entry_id", entries.map((e) => e.id)) : { data: [] };
  const cal = new Map((totals ?? []).map((t) => [t.entry_id as string, t.calories === null ? null : Number(t.calories)]));
  const history: HistoryEntry[] = entries.map((e) => ({ id: e.id, name: e.name, meal_type: e.meal_type as MealType, local_date: e.local_date, calories: cal.get(e.id) ?? null }));
  const suggestions = suggestRepeats({ today, hour, history, todayEntries: history.filter((e) => e.local_date === today) });
  return ok({ today, suggestions });
});
