import { z } from "zod";
import { check, handler, ok, parseJson, requireUser } from "@/lib/api";
import { createAdminClient } from "@/lib/supabase/server";

const sub = z.object({
  endpoint: z.string().url().max(1000).refine((u) => u.startsWith("https://"), "Invalid endpoint"),
  keys: z.object({ p256dh: z.string().min(10).max(200), auth: z.string().min(8).max(100) }),
});

/** The iPhone app. `previous` is this phone's old token when Apple has issued a new one. */
const iosDevice = z.object({
  platform: z.literal("ios"),
  token: z.string().regex(/^[0-9a-f]{32,200}$/i).transform((t) => t.toLowerCase()),
  environment: z.enum(["sandbox", "production"]),
  previous: z.string().max(200).optional(),
});

export const POST = handler(async (req: Request) => {
  const { profile, supabase } = await requireUser();
  const body = await parseJson(req, z.union([iosDevice, sub]));
  if ("token" in body) {
    const endpoint = `apns:${body.token}`;
    const row = { user_id: profile.id, endpoint, platform: "ios", environment: body.environment, user_agent: "iPhone app", failure_count: 0 };
    // One row per phone, owned by whoever is signed in on it now.
    const { data: existing } = await createAdminClient().from("push_subscriptions").select("user_id").eq("endpoint", endpoint).maybeSingle();
    if (existing && existing.user_id !== profile.id) await createAdminClient().from("push_subscriptions").delete().eq("endpoint", endpoint);
    check(await createAdminClient().from("push_subscriptions").upsert(row, { onConflict: "endpoint" }));
    if (body.previous && body.previous !== body.token) await supabase.from("push_subscriptions").delete().eq("endpoint", `apns:${body.previous}`);
    return ok({ subscribed: true });
  }
  // A push endpoint identifies one device/browser; whoever subscribes last owns it.
  await createAdminClient().from("push_subscriptions").delete().eq("endpoint", body.endpoint);
  check(
    await supabase.from("push_subscriptions").insert({
      user_id: profile.id,
      endpoint: body.endpoint,
      p256dh: body.keys.p256dh,
      auth: body.keys.auth,
      user_agent: (req.headers.get("user-agent") ?? "").slice(0, 200),
    }),
  );
  return ok({ subscribed: true });
});

export const DELETE = handler(async (req: Request) => {
  const { supabase } = await requireUser();
  const body = await parseJson(req, z.object({ endpoint: z.string().max(1000).optional() }));
  if (body.endpoint) check(await supabase.from("push_subscriptions").delete().eq("endpoint", body.endpoint));
  else check(await supabase.from("push_subscriptions").delete().not("id", "is", null));
  return ok({ subscribed: false });
});
