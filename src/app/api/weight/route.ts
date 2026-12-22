import { z } from "zod";
import { check, handler, ok, parseJson, requireUser } from "@/lib/api";
import { resolveLogTime } from "@/lib/meals";
import { isoDateStr, timeStr } from "@/lib/validation";

export const GET = handler(async () => {
  const { supabase } = await requireUser();
  const weights = check(await supabase.from("weight_entries").select("id, weight_kg, measured_at, local_date, note, source, excluded").order("measured_at", { ascending: false }).limit(3000));
  return ok({ weights: (weights ?? []).map((w: { weight_kg: number }) => ({ ...w, weight_kg: Number(w.weight_kg) })) });
});

export const POST = handler(async (req: Request) => {
  const { profile, supabase } = await requireUser();
  const body = await parseJson(req, z.object({ weight_kg: z.number().min(20).max(400), local_date: isoDateStr, time: timeStr.optional(), note: z.string().max(500).nullable().optional(), client_request_id: z.uuid().optional() }));
  const t = resolveLogTime(profile, body.local_date, body.time);
  if (body.client_request_id) {
    const { data: saved } = await supabase.from("weight_entries").select("*").eq("client_request_id", body.client_request_id).maybeSingle();
    if (saved) return ok({ weight: saved });
  }
  const weight = check(
    await supabase
      .from("weight_entries")
      .insert({ client_request_id: body.client_request_id ?? null, user_id: profile.id, weight_kg: body.weight_kg, measured_at: t.logged_at, local_date: t.local_date, timezone: t.timezone, note: body.note ?? null, source: "manual" })
      .select("*")
      .single(),
  );
  return ok({ weight });
});
