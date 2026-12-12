import { timingSafeEqual } from "crypto";
import { after, NextResponse } from "next/server";
import { stravaEnv } from "@/lib/env";
import { isStravaEvent, processStravaEvents } from "@/lib/health/strava";
import { createAdminClient } from "@/lib/supabase/server";

export const maxDuration = 60;

const same = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/** Subscription validation: echo hub.challenge when the verify token matches. */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const token = stravaEnv.webhookVerifyToken;
  if (!token || q.get("hub.mode") !== "subscribe" || !same(q.get("hub.verify_token") ?? "", token)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  return NextResponse.json({ "hub.challenge": q.get("hub.challenge") ?? "" });
}

/** Event delivery: store and acknowledge within Strava's 2-second limit, then process. */
export async function POST(req: Request) {
  if (!stravaEnv.configured) return NextResponse.json({ ok: true });
  const text = await req.text();
  if (text.length > 10_000) return NextResponse.json({ ok: true });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return NextResponse.json({ ok: true });
  }
  if (!isStravaEvent(body)) return NextResponse.json({ ok: true });
  const expected = stravaEnv.webhookSubscriptionId;
  if (expected && String(body.subscription_id ?? "") !== expected) return NextResponse.json({ ok: true });
  const admin = createAdminClient();
  // Only events for athletes connected to Point & Eat are kept.
  const { data: integ } = await admin.from("health_integrations").select("id").eq("provider", "strava").eq("external_account_id", String(body.owner_id)).neq("status", "disconnected").maybeSingle();
  if (!integ) return NextResponse.json({ ok: true });
  const updates = body.updates && typeof body.updates === "object" ? Object.fromEntries(Object.entries(body.updates).filter(([k]) => ["authorized", "type", "private", "visibility"].includes(k))) : {};
  await admin.from("strava_webhook_events").insert({
    owner_id: String(body.owner_id),
    object_type: body.object_type,
    object_id: String(body.object_id),
    aspect_type: body.aspect_type,
    updates,
    event_time: new Date(body.event_time * 1000).toISOString(),
  });
  after(() => processStravaEvents({ ownerId: String(body.owner_id) }).catch(() => undefined));
  return NextResponse.json({ ok: true });
}
