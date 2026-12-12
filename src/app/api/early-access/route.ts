import { after } from "next/server";
import { handler, HttpError, ok, parseJson } from "@/lib/api";
import { earlyAccessSchema, GOALS, labelFor, PLATFORMS } from "@/lib/early-access";
import { notifyAdmins } from "@/lib/push";
import { createAdminClient } from "@/lib/supabase/server";

/**
 * Public early-access request from pointandeat.com/download. Stores the
 * request (re-submitting with the same email updates it) and pushes a
 * notification to every admin.
 */
const attempts = new Map<string, { n: number; at: number }>();

export const POST = handler(async (req: Request) => {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  const now = Date.now();
  const a = attempts.get(ip);
  if (a && now - a.at < 10 * 60_000 && a.n >= 5) throw new HttpError(429, "rate_limited", "Too many requests. Please try again in a few minutes.");
  attempts.set(ip, a && now - a.at < 10 * 60_000 ? { n: a.n + 1, at: a.at } : { n: 1, at: now });

  const body = await parseJson(req, earlyAccessSchema);
  if (body.website) return ok({ ok: true }); // bot

  const admin = createAdminClient();
  const { data: existing } = await admin.from("early_access_requests").select("id").eq("email", body.email).maybeSingle();
  const row = {
    first_name: body.first_name,
    email: body.email,
    age_range: body.age_range,
    goal: body.goal,
    platform: body.platform,
    tracking_now: body.tracking_now ?? null,
    heard_from: body.heard_from || null,
    wish: body.wish || null,
    marketing_opt_in: body.marketing_opt_in,
    source: body.source ?? null,
  };
  const { error } = await admin.from("early_access_requests").upsert(row, { onConflict: "email" });
  if (error) throw error;

  if (!existing) {
    // Notify after responding, so the visitor never waits on push delivery.
    after(() =>
      notifyAdmins({
        title: "New early-access request",
        body: `${body.first_name} · ${labelFor(GOALS, body.goal)} · ${labelFor(PLATFORMS, body.platform)}`,
        url: "/admin?tab=early-access",
      }),
    );
  }
  return ok({ ok: true, updated: Boolean(existing) });
});
