import { z } from "zod";
import { handler, HttpError, ok, parseJson, requireUser, uuid } from "@/lib/api";
import { getEntry, resolveLogTime, saveNewEntry } from "@/lib/meals";
import { isoDateStr, mealType, timeStr } from "@/lib/validation";

const schema = z.object({
  client_request_id: z.string().uuid(),
  local_date: isoDateStr,
  time: timeStr.optional(),
  meal_type: mealType.optional(),
  serving_multiplier: z.number().positive().max(50).optional(),
});

/** Repeat a meal (no AI call): copies ingredients and nutrition exactly. */
export const POST = handler(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  if (!uuid.safeParse(id).success) throw new HttpError(400, "invalid_id", "Invalid meal id.");
  const { profile, supabase } = await requireUser();
  const body = await parseJson(req, schema);
  const src = await getEntry(supabase, id);
  const time = resolveLogTime(profile, body.local_date, body.time, body.meal_type ?? src.meal_type);
  const res = await saveNewEntry(supabase, {
    client_request_id: body.client_request_id,
    name: src.name,
    description: src.description,
    time,
    method: "repeat",
    serving_multiplier: body.serving_multiplier ?? src.serving_multiplier,
    confidence: src.confidence,
    ai_meta: { assumptions: src.ai_meta?.assumptions ?? [], brand: src.ai_meta?.brand ?? null },
    notes: src.notes,
    ingredients: src.ingredients,
  });
  return ok({ entry: await getEntry(supabase, res.id), duplicate: res.duplicate });
});
