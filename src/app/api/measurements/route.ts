import { z } from "zod";
import { check, handler, ok, parseJson, requireUser } from "@/lib/api";
import { isoDateStr } from "@/lib/validation";

export const GET = handler(async () => {
  const { supabase } = await requireUser();
  const rows = check(await supabase.from("body_measurements").select("*").order("measured_on", { ascending: false }).limit(1000));
  return ok({ measurements: (rows ?? []).map((m: { value_cm: number }) => ({ ...m, value_cm: Number(m.value_cm) })) });
});

export const POST = handler(async (req: Request) => {
  const { profile, supabase } = await requireUser();
  const body = await parseJson(req, z.object({ kind: z.string().trim().min(1).max(40), value_cm: z.number().positive().max(400), measured_on: isoDateStr, note: z.string().max(500).nullable().optional() }));
  const measurement = check(await supabase.from("body_measurements").insert({ user_id: profile.id, ...body, kind: body.kind.toLowerCase() }).select("*").single());
  return ok({ measurement });
});
