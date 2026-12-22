import { cookies } from "next/headers";
import { z } from "zod";
import { handler, HttpError, ok, parseJson, requireUser } from "@/lib/api";
import { ATTRIBUTION_COOKIE, cleanValue, parseAttributionCookie } from "@/lib/attribution";
import { CLIENT_EVENT_NAMES, eventPropsSchema, track, type EventName } from "@/lib/events";
import { createAdminClient } from "@/lib/supabase/server";

/** Per-user cap on events sent from the app. */
const MAX_PER_HOUR = 60;

const bodySchema = z.object({
  name: z.string().max(60),
  props: eventPropsSchema.optional(),
  local_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

/** The device's local date if plausible (within a day of UTC today), else UTC today. */
function dayKey(localDate: string | undefined, now = new Date()): string {
  const utc = now.toISOString().slice(0, 10);
  if (!localDate) return utc;
  const diff = Math.abs(new Date(`${localDate}T00:00:00Z`).getTime() - new Date(`${utc}T00:00:00Z`).getTime());
  return Number.isFinite(diff) && diff <= 86_400_000 ? localDate : utc;
}

/** First touch: copy the marketing-site attribution cookie (and/or an install source) into user_attribution. */
async function recordAttribution(userId: string, installSource: string | null) {
  const admin = createAdminClient();
  const attr = parseAttributionCookie((await cookies()).get(ATTRIBUTION_COOKIE)?.value);
  if (attr || installSource) {
    const row = { user_id: userId, ...(attr ?? {}), install_source: installSource };
    await admin.from("user_attribution").upsert(row, { onConflict: "user_id", ignoreDuplicates: true });
  }
  if (installSource) {
    await admin.from("user_attribution").update({ install_source: installSource }).eq("user_id", userId).is("install_source", null);
  }
}

/**
 * Product events from the signed-in app. Only client-safe event names are
 * accepted; props are small flat values (never health data).
 */
export const POST = handler(async (req: Request) => {
  const { user } = await requireUser();
  const body = await parseJson(req, bodySchema, 5_000);
  if (!(CLIENT_EVENT_NAMES as string[]).includes(body.name)) throw new HttpError(400, "unknown_event", "Unknown event.");
  const name = body.name as EventName;
  const props = body.props ?? {};

  const admin = createAdminClient();
  const since = new Date(Date.now() - 3_600_000).toISOString();
  const { count } = await admin.from("events").select("id", { count: "exact", head: true }).eq("user_id", user.id).eq("source", "app").gte("created_at", since);
  if ((count ?? 0) >= MAX_PER_HOUR) throw new HttpError(429, "rate_limited", "Too many events. Try again later.");

  const day = dayKey(body.local_date);
  let dedupeKey: string | undefined;
  if (name === "app_opened") dedupeKey = `app_opened:${user.id}:${day}`;
  else if (name === "install") dedupeKey = `install:${user.id}`;
  else if (name === "paywall_viewed") dedupeKey = `paywall:${user.id}:${cleanValue(props.placement, 60) ?? "app"}:${day}`;

  if (name === "push_clicked") {
    const messageId = z.string().uuid().safeParse(props.message_id);
    if (!messageId.success) throw new HttpError(400, "bad_message", "Unknown message.");
    dedupeKey = `push_clicked:${messageId.data}`;
    await admin.from("message_log").update({ clicked_at: new Date().toISOString() }).eq("id", messageId.data).eq("user_id", user.id).eq("channel", "push").is("clicked_at", null);
  }

  const installSource = name === "install" ? cleanValue(props.install_source, 200) : null;
  try {
    await recordAttribution(user.id, installSource);
  } catch {
    /* attribution never blocks the event */
  }
  const stored = await track(user.id, name, { ...props, ...(name === "app_opened" ? { local_date: day } : {}) }, { source: "app", dedupeKey });
  return ok({ ok: true, stored });
});
