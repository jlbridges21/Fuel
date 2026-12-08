import { z } from "zod";
import { check, handler, isoDate, ok, parseJson, requireRunUser } from "@/lib/api";
import { RECORD_DISTANCES } from "@/lib/run/analytics";

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("add"), record_type: z.string().min(1).max(40), distance_km: z.number().positive().max(400), duration_s: z.number().positive().max(400000), achieved_on: isoDate, race_name: z.string().max(100).nullable().optional(), notes: z.string().max(300).nullable().optional() }),
  z.object({ action: z.literal("update"), id: z.string().uuid(), duration_s: z.number().positive().max(400000).optional(), achieved_on: isoDate.optional(), race_name: z.string().max(100).nullable().optional(), notes: z.string().max(300).nullable().optional() }),
  z.object({ action: z.literal("delete"), id: z.string().uuid() }),
]);

export const GET = handler(async () => {
  const { supabase } = await requireRunUser();
  return ok({ records: check(await supabase.from("personal_records").select("*").order("achieved_on", { ascending: false })), distances: RECORD_DISTANCES });
});

/** Manual records are labelled as such; automatic ones come only from well-supported data. */
export const POST = handler(async (req: Request) => {
  const { profile, supabase } = await requireRunUser();
  const b = await parseJson(req, schema);
  if (b.action === "add") return ok({ record: check(await supabase.from("personal_records").insert({ user_id: profile.id, record_type: b.record_type, distance_km: b.distance_km, duration_s: b.duration_s, achieved_on: b.achieved_on, source: "manual", race_name: b.race_name ?? null, notes: b.notes ?? null }).select("*").single()) });
  if (b.action === "update") {
    const { id, action, ...fields } = b;
    void action;
    return ok({ record: check(await supabase.from("personal_records").update(fields).eq("id", id).select("*").single()) });
  }
  check(await supabase.from("personal_records").delete().eq("id", b.id));
  return ok({ deleted: true });
});
