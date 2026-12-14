import { z } from "zod";
import { handler, ok, parseQuery } from "@/lib/api";
import { requireStaff } from "@/lib/ops/auth";
import { eventLabel } from "@/lib/ops/event-names";
import { idParam, type IdRouteContext } from "@/lib/ops/params";
import { createAdminClient } from "@/lib/supabase/server";

const query = z.object({
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  name: z
    .string()
    .regex(/^[a-z][a-z0-9_]{1,59}$/)
    .optional()
    .or(z.literal("").transform(() => undefined)),
});

/** Props never shown for these events: a meal is "Meal logged" plus a time, nothing else. */
const NO_PROPS = new Set(["meal_logged"]);

/** One user's events, newest first, paged. */
export const GET = handler(async (req: Request, routeCtx: IdRouteContext) => {
  await requireStaff();
  const id = await idParam(routeCtx, "user id");
  const q = parseQuery(req.url, query);
  let s = createAdminClient().from("events").select("id, name, props, source, occurred_at", { count: "exact" }).eq("user_id", id);
  if (q.name) s = s.eq("name", q.name);
  const { data, count, error } = await s.order("occurred_at", { ascending: false }).order("id", { ascending: false }).range((q.page - 1) * q.limit, q.page * q.limit - 1);
  if (error) throw error;
  const events = (data ?? []).map((e) => ({
    id: e.id as number,
    name: e.name as string,
    label: e.name === "meal_logged" ? "Meal logged" : eventLabel(e.name as string),
    props: NO_PROPS.has(e.name as string) ? {} : ((e.props as Record<string, unknown>) ?? {}),
    source: e.source as string,
    occurred_at: e.occurred_at as string,
  }));
  return ok({ events, total: count ?? 0, page: q.page, limit: q.limit });
});
