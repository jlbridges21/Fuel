import { z } from "zod";
import { handler, HttpError, ok, parseJson, requireAdmin } from "@/lib/api";
import { serverEnv, stravaEnv } from "@/lib/env";
import { redirectUri, webhookSubscription } from "@/lib/health/strava";

/** Owner setup status for the Strava API application (no athlete data). */
export const GET = handler(async () => {
  await requireAdmin();
  const base = {
    configured: stravaEnv.configured,
    missing: [!stravaEnv.clientId && "STRAVA_CLIENT_ID", !stravaEnv.clientSecret && "STRAVA_CLIENT_SECRET", !stravaEnv.webhookVerifyToken && "STRAVA_WEBHOOK_VERIFY_TOKEN"].filter(Boolean),
    callbackDomain: new URL(serverEnv.appUrl).host,
    redirectUri: redirectUri(),
    webhookUrl: `${serverEnv.appUrl.replace(/\/$/, "")}/api/strava/webhook`,
    retentionDays: stravaEnv.retentionDays,
    /** Strava's API Policy (§2.4, §9.3) requires a support contact for users. */
    supportEmail: process.env.NEXT_PUBLIC_SUPPORT_EMAIL ?? null,
    privacyUrl: `${serverEnv.appUrl.replace(/\/$/, "")}/privacy`,
  };
  if (!stravaEnv.configured) return ok({ ...base, subscription: null });
  const sub = await webhookSubscription("view").catch(() => null);
  const list = Array.isArray(sub?.body) ? (sub!.body as Array<{ id: number; callback_url: string }>) : [];
  return ok({ ...base, subscription: list[0] ? { id: String(list[0].id), callback_url: list[0].callback_url } : null });
});

/** Create (or remove) the app's single webhook subscription. */
export const POST = handler(async (req: Request) => {
  await requireAdmin();
  if (!stravaEnv.configured) throw new HttpError(400, "not_configured", "Add the Strava environment variables first.");
  const { action, id } = await parseJson(req, z.object({ action: z.enum(["create", "delete"]), id: z.string().regex(/^\d+$/).optional() }), 500);
  const r = await webhookSubscription(action, id);
  if (r.status >= 400) throw new HttpError(400, "strava_webhook", `Strava refused the request (${r.status}). ${JSON.stringify(r.body ?? "").slice(0, 200)}`);
  return ok({ result: r.body });
});
