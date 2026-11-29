import { z } from "zod";
import { check, handler, ok, parseJson, parseQuery, requireUser } from "@/lib/api";
import { FUEL_NOTIFICATION_KINDS, NOTIFICATION_DEFAULTS, NOTIFICATION_KINDS, RUN_NOTIFICATION_KINDS } from "@/lib/notifications";

export const GET = handler(async (req: Request) => {
  const { supabase } = await requireUser();
  const { scope } = parseQuery(req.url, z.object({ scope: z.enum(["fuel", "run"]).default("fuel") }));
  const kinds = scope === "run" ? RUN_NOTIFICATION_KINDS : FUEL_NOTIFICATION_KINDS;
  const rows = check(await supabase.from("notification_preferences").select("*")) ?? [];
  const subs = check(await supabase.from("push_subscriptions").select("id")) ?? [];
  const prefs = kinds.map((kind) => {
    const r = rows.find((x: { kind: string }) => x.kind === kind);
    return r ? { kind, enabled: r.enabled, time_local: String(r.time_local).slice(0, 5), days: r.days } : { kind, enabled: false, time_local: NOTIFICATION_DEFAULTS[kind].time, days: NOTIFICATION_DEFAULTS[kind].days };
  });
  return ok({ prefs, subscribed: subs.length > 0 });
});

const schema = z.object({
  prefs: z.array(z.object({
    kind: z.enum(NOTIFICATION_KINDS),
    enabled: z.boolean(),
    time_local: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    days: z.array(z.number().int().min(0).max(6)).min(1).max(7),
  })).max(NOTIFICATION_KINDS.length),
});

export const PUT = handler(async (req: Request) => {
  const { profile, supabase } = await requireUser();
  const { prefs } = await parseJson(req, schema);
  check(await supabase.from("notification_preferences").upsert(prefs.map((p) => ({ ...p, user_id: profile.id, updated_at: new Date().toISOString() })), { onConflict: "user_id,kind" }));
  return ok({ saved: true });
});
