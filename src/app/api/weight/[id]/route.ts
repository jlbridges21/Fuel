import { z } from "zod";
import { check, handler, HttpError, ok, parseJson, requireUser, uuid } from "@/lib/api";
import { resolveLogTime } from "@/lib/meals";
import { isoDateStr, timeStr } from "@/lib/validation";

type Ctx = { params: Promise<{ id: string }> };
async function idOf(ctx: Ctx) {
  const { id } = await ctx.params;
  if (!uuid.safeParse(id).success) throw new HttpError(400, "invalid_id", "Invalid id.");
  return id;
}

export const PATCH = handler(async (req: Request, ctx: Ctx) => {
  const id = await idOf(ctx);
  const { profile, supabase } = await requireUser();
  const body = await parseJson(req, z.object({ weight_kg: z.number().min(20).max(400).optional(), local_date: isoDateStr.optional(), time: timeStr.optional(), note: z.string().max(500).nullable().optional(), excluded: z.boolean().optional() }));
  const update: Record<string, unknown> = {};
  if (body.weight_kg !== undefined) update.weight_kg = body.weight_kg;
  if (body.note !== undefined) update.note = body.note;
  if (body.excluded !== undefined) update.excluded = body.excluded;
  update.updated_at = new Date().toISOString();
  if (body.local_date) {
    const t = resolveLogTime(profile, body.local_date, body.time ?? "08:00");
    update.measured_at = t.logged_at;
    update.local_date = t.local_date;
  }
  const weight = check(await supabase.from("weight_entries").update(update).eq("id", id).select("*").maybeSingle());
  if (!weight) throw new HttpError(404, "not_found", "Not found.");
  return ok({ weight });
});

export const DELETE = handler(async (_req: Request, ctx: Ctx) => {
  const id = await idOf(ctx);
  const { supabase } = await requireUser();
  check(await supabase.from("weight_entries").delete().eq("id", id));
  return ok({ deleted: true });
});
