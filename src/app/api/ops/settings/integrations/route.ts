import { handler, ok } from "@/lib/api";
import { requireOwner } from "@/lib/ops/auth";
import { getState } from "@/lib/ops/state";
import { apnsEnv, appleEnv, integrations, sentryConfigured, opsEnv, opsIntegrations, serverEnv } from "@/lib/env";

interface RunState {
  last_run_at?: string;
  last_ok_at?: string;
  last_error?: string;
  last_error_at?: string;
  detail?: Record<string, unknown>;
}

/** Which integrations are configured and when each last ran (owners only; never returns secret values). */
export const GET = handler(async () => {
  await requireOwner();
  const runs = Object.fromEntries(
    await Promise.all(
      ["automations", "admin_digests", "resend_webhook", "revenuecat_webhook"].map(async (k) => [k, (await getState<RunState>(`run:${k}`)) ?? null] as const),
    ),
  );
  const factsRefreshed = await getState<{ at?: string }>("user_facts_refreshed");
  return ok({
    integrations: [
      {
        key: "email",
        name: "Email (Resend)",
        configured: opsIntegrations.email,
        missing: [!opsEnv.resendApiKey && "RESEND_API_KEY", !opsEnv.emailFrom && "EMAIL_FROM"].filter(Boolean),
        optionalMissing: [!opsEnv.emailReplyTo && "EMAIL_REPLY_TO", !opsEnv.unsubscribeSecret && "EMAIL_UNSUBSCRIBE_SECRET"].filter(Boolean),
        lastRun: null,
        note: opsEnv.emailFrom ? `Sends as ${opsEnv.emailFrom}` : null,
      },
      {
        key: "postal",
        name: "Marketing email footer address",
        configured: Boolean(opsEnv.companyPostalAddress),
        missing: opsEnv.companyPostalAddress ? [] : ["COMPANY_POSTAL_ADDRESS"],
        optionalMissing: [],
        lastRun: null,
        note: "Required by US anti-spam law; marketing email is held until it's set.",
      },
      {
        key: "resend_webhook",
        name: "Email tracking (Resend webhook)",
        configured: opsIntegrations.emailWebhook,
        missing: opsIntegrations.emailWebhook ? [] : ["RESEND_WEBHOOK_SECRET"],
        optionalMissing: [],
        lastRun: runs.resend_webhook,
        note: `${opsEnv.adminUrl}/api/webhooks/resend`,
      },
      {
        key: "revenuecat",
        name: "Billing (RevenueCat webhook)",
        configured: opsIntegrations.revenuecat,
        missing: opsIntegrations.revenuecat ? [] : ["REVENUECAT_WEBHOOK_AUTH"],
        optionalMissing: opsIntegrations.revenuecatApi ? [] : ["REVENUECAT_API_KEY"],
        lastRun: runs.revenuecat_webhook,
        note: `${opsEnv.adminUrl}/api/webhooks/revenuecat`,
      },
      {
        key: "push",
        name: "Push notifications (website)",
        configured: integrations.webPush,
        missing: integrations.webPush ? [] : ["NEXT_PUBLIC_VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY"],
        optionalMissing: [],
        lastRun: null,
        note: null,
      },
      {
        key: "apns",
        name: "Push notifications (iPhone app)",
        configured: apnsEnv.configured,
        missing: [!apnsEnv.teamId && "APPLE_TEAM_ID", !apnsEnv.keyId && "APNS_KEY_ID", !apnsEnv.privateKey && "APNS_PRIVATE_KEY"].filter(Boolean),
        optionalMissing: [],
        lastRun: null,
        note: null,
      },
      {
        key: "apple",
        name: "Sign in with Apple",
        configured: appleEnv.configured,
        missing: [!appleEnv.teamId && "APPLE_TEAM_ID", !appleEnv.signInKeyId && "APPLE_SIGNIN_KEY_ID", !appleEnv.signInPrivateKey && "APPLE_SIGNIN_PRIVATE_KEY"].filter(Boolean),
        optionalMissing: [],
        lastRun: null,
        note: "Used to end Apple's access when someone deletes their account. Apple requires it.",
      },
      {
        key: "sentry",
        name: "Crash reports (Sentry)",
        configured: sentryConfigured(),
        missing: sentryConfigured() ? [] : ["NEXT_PUBLIC_SENTRY_DSN"],
        optionalMissing: [],
        lastRun: null,
        note: "Website only. The iPhone app's copy is PE_SENTRY_DSN in ios/App/Config/Shared.xcconfig.",
      },
      {
        key: "cron",
        name: "Scheduled jobs",
        configured: opsIntegrations.cron,
        missing: serverEnv.cronSecret ? [] : ["CRON_SECRET"],
        optionalMissing: [],
        lastRun: runs.automations,
        note: "Automations every 5 minutes and digests hourly, via supabase/scheduled-jobs.sql.",
      },
    ],
    runs,
    userFactsRefreshedAt: factsRefreshed?.at ?? null,
  });
});
