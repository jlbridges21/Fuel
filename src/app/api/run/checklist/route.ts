import { z } from "zod";
import { check, handler, HttpError, ok, parseJson, requireRunUser } from "@/lib/api";
import { CHECKLIST_DEFAULTS } from "@/lib/run/race";

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("add"), race_id: z.string().uuid(), category: z.string().trim().min(1).max(40), label: z.string().trim().min(1).max(160) }),
  z.object({ action: z.literal("toggle"), id: z.string().uuid(), done: z.boolean() }),
  z.object({ action: z.literal("remove"), id: z.string().uuid() }),
  z.object({ action: z.literal("reset"), race_id: z.string().uuid(), defaults: z.boolean().default(false) }),
]);

/** Editable race-day checklist. */
export const POST = handler(async (req: Request) => {
  const { profile, supabase } = await requireRunUser();
  const b = await parseJson(req, schema);
  if (b.action === "add") {
    const { count } = await supabase.from("race_checklist_items").select("id", { count: "exact", head: true }).eq("race_id", b.race_id);
    if ((count ?? 0) >= 100) throw new HttpError(400, "too_many", "That's a long checklist — remove some items first.");
    return ok({ item: check(await supabase.from("race_checklist_items").insert({ user_id: profile.id, race_id: b.race_id, category: b.category, label: b.label, position: count ?? 0 }).select("*").single()) });
  }
  if (b.action === "toggle") return ok({ item: check(await supabase.from("race_checklist_items").update({ done: b.done }).eq("id", b.id).select("*").single()) });
  if (b.action === "remove") {
    check(await supabase.from("race_checklist_items").delete().eq("id", b.id));
    return ok({ removed: true });
  }
  if (b.defaults) {
    check(await supabase.from("race_checklist_items").delete().eq("race_id", b.race_id));
    let pos = 0;
    check(await supabase.from("race_checklist_items").insert(CHECKLIST_DEFAULTS.flatMap((c) => c.items.map((label) => ({ user_id: profile.id, race_id: b.race_id, category: c.category, label, position: pos++ })))));
  } else check(await supabase.from("race_checklist_items").update({ done: false }).eq("race_id", b.race_id));
  return ok({ reset: true });
});
