import { check, handler, ok, requireUser } from "@/lib/api";
import { addDaysIso, todayIn } from "@/lib/dates";
import { ENTRY_SELECT, hydrateEntries } from "@/lib/meals";

/** Recent and frequent meals for quick repeat logging (last 60 days, de-duplicated by name). */
export const GET = handler(async () => {
  const { profile, supabase } = await requireUser();
  const since = addDaysIso(todayIn(profile.timezone), -60);
  const rows = check(
    await supabase.from("food_entries").select(ENTRY_SELECT).is("deleted_at", null).gte("local_date", since).order("logged_at", { ascending: false }).limit(150),
  );
  const entries = await hydrateEntries(supabase, rows ?? []);
  const byName = new Map<string, { entry: (typeof entries)[number]; count: number }>();
  for (const e of entries) {
    const key = e.name.trim().toLowerCase();
    const cur = byName.get(key);
    if (cur) cur.count++;
    else byName.set(key, { entry: e, count: 1 });
  }
  const all = [...byName.values()];
  const recent = all.slice(0, 20).map((x) => ({ ...x.entry, times: x.count }));
  const frequent = [...all].filter((x) => x.count > 1).sort((a, b) => b.count - a.count).slice(0, 8).map((x) => ({ ...x.entry, times: x.count }));
  return ok({ recent, frequent });
});
