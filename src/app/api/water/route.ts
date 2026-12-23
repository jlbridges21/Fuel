import { z } from "zod";
import { check, handler, ok, parseJson } from "@/lib/api";
import { requireUserOrDevice } from "@/lib/device";
import { resolveLogTime } from "@/lib/meals";
import { isoDateStr, timeStr } from "@/lib/validation";

export const POST = handler(async (req: Request) => {
  const { profile, supabase } = await requireUserOrDevice();
  const body = await parseJson(req, z.object({ amount_ml: z.number().positive().max(5000), local_date: isoDateStr, time: timeStr.optional(), client_request_id: z.uuid().optional() }));
  const t = resolveLogTime(profile, body.local_date, body.time);
  if (body.client_request_id) {
    const { data: saved } = await supabase.from("water_entries").select("*").eq("client_request_id", body.client_request_id).maybeSingle();
    if (saved) return ok({ water: saved });
  }
  const water = check(
    await supabase.from("water_entries").insert({ client_request_id: body.client_request_id ?? null, user_id: profile.id, amount_ml: body.amount_ml, logged_at: t.logged_at, local_date: t.local_date }).select("*").single(),
  );
  return ok({ water });
});
