import { z } from "zod";
import { handler, HttpError, ok, parseQuery, requireUser } from "@/lib/api";
import { daysBetween } from "@/lib/dates";
import { achievementRange } from "@/lib/health/context";
import { isoDateStr } from "@/lib/validation";

/** Goal-achievement status per date for the Home calendar (no AI). */
export const GET = handler(async (req: Request) => {
  const { profile, supabase } = await requireUser();
  const { from, to } = parseQuery(req.url, z.object({ from: isoDateStr, to: isoDateStr }));
  if (from > to || daysBetween(from, to) > 62) throw new HttpError(400, "invalid_range", "Choose a range of up to 2 months.");
  return ok({ days: await achievementRange(supabase, profile, from, to) });
});
