import { z } from "zod";
import { check, handler, ok, parseJson, requireUser } from "@/lib/api";
import { resolveLogTime } from "@/lib/meals";
import { isoDateStr, timeStr } from "@/lib/validation";

export const POST = handler(async (req: Request) => {
  const { profile, supabase } = await requireUser();
  const body = await parseJson(req, z.object({ amount_ml: z.number().positive().max(5000), local_date: isoDateStr, time: timeStr.optional() }));
  const t = resolveLogTime(profile, body.local_date, body.time);
  const water = check(
    await supabase.from("water_entries").insert({ user_id: profile.id, amount_ml: body.amount_ml, logged_at: t.logged_at, local_date: t.local_date }).select("*").single(),
  );
  return ok({ water });
});
