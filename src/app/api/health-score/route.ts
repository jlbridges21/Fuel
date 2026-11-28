import { z } from "zod";
import { handler, ok, parseQuery, requireUser } from "@/lib/api";
import { addDaysIso, todayIn } from "@/lib/dates";
import { scoreRange } from "@/lib/health/context";
import { periodScore, SCORE_VERSION, SCORE_WEIGHTS } from "@/lib/health-score";

/** Deterministic Health Scores (no AI). */
export const GET = handler(async (req: Request) => {
  const { profile, supabase } = await requireUser();
  const q = parseQuery(req.url, z.object({ days: z.coerce.number().int().min(1).max(366).default(30), from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }));
  const today = todayIn(profile.timezone);
  const end = q.to ?? today;
  const start = q.from && q.from <= end ? (q.from < addDaysIso(end, -365) ? addDaysIso(end, -365) : q.from) : addDaysIso(end, -(q.days - 1));
  const { data: health } = await supabase.from("user_health_profiles").select("goal").maybeSingle();
  const { days } = await scoreRange(supabase, profile, start, end, { goal: health?.goal ?? null });
  const last7 = days.filter((d) => d.date > addDaysIso(today, -7));
  const last30 = days.filter((d) => d.date > addDaysIso(today, -30));
  return ok({
    start,
    end,
    today: days.find((d) => d.date === today) ?? null,
    days: days.map(({ adjustment, ...d }) => ({ ...d, adjustedCalories: adjustment?.adjusted.calories ?? null })),
    week: periodScore(last7),
    month: periodScore(last30),
    range: periodScore(days),
    weights: SCORE_WEIGHTS,
    version: SCORE_VERSION,
  });
});
