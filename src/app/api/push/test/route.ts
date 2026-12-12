import { z } from "zod";
import { check, handler, HttpError, ok, parseJson, requireUser } from "@/lib/api";
import { integrations } from "@/lib/env";
import { sendPush, type PushSubRow } from "@/lib/push";

const lastTest = new Map<string, number>();

/** Sends a test notification to every device the signed-in user has enabled reminders on. */
export const POST = handler(async (req: Request) => {
  const { profile, supabase } = await requireUser();
  const body = await parseJson(req, z.object({ endpoint: z.string().max(1000).optional() }));
  if (!integrations.push) throw new HttpError(503, "push_unconfigured", "Push notifications aren't configured on this server.");
  const last = lastTest.get(profile.id) ?? 0;
  if (Date.now() - last < 5_000) throw new HttpError(429, "rate_limited", "Give it a few seconds before sending another test.");
  lastTest.set(profile.id, Date.now());

  const subs = check(await supabase.from("push_subscriptions").select("id, user_id, endpoint, p256dh, auth, failure_count, user_agent").eq("user_id", profile.id)) as PushSubRow[];
  if (!subs.length) throw new HttpError(409, "no_subscription", "No devices have reminders turned on. Tap Enable first.");
  const results = await sendPush(subs, { title: "Point & Eat test", body: "Notifications are working on this device. 🎉", url: "/profile/notifications" }, 120);
  return ok({
    results: results.map((r) => ({ ...r, thisDevice: Boolean(body.endpoint) && subs.find((s) => s.id === r.id)?.endpoint === body.endpoint })),
    thisDeviceRegistered: body.endpoint ? subs.some((s) => s.endpoint === body.endpoint) : null,
  });
});
