import { z } from "zod";
import { check, handler, isoDate, ok, parseJson, requireUser } from "@/lib/api";

export const PUT = handler(async (req: Request) => {
  const { profile, supabase } = await requireUser();
  const { date, completed } = await parseJson(req, z.object({ date: isoDate, completed: z.boolean() }));
  if (completed) {
    check(await supabase.from("daily_log_status").upsert({ user_id: profile.id, local_date: date, completed: true, updated_at: new Date().toISOString() }));
  } else {
    check(await supabase.from("daily_log_status").delete().eq("local_date", date));
  }
  return ok({ completed });
});
