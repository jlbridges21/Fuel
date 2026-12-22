import "server-only";

/**
 * Server-side environment access. Required values throw a clear error when
 * missing; optional integrations simply report themselves as unconfigured.
 */
function read(name: string): string | undefined {
  const v = process.env[name];
  return v && v.trim() !== "" ? v.trim() : undefined;
}

function required(name: string, ...fallbacks: string[]): string {
  for (const n of [name, ...fallbacks]) {
    const v = read(n);
    if (v) return v;
  }
  throw new Error(`Missing required environment variable ${name}. See .env.example and README.md.`);
}

export const serverEnv = {
  get supabaseUrl() {
    return required("NEXT_PUBLIC_SUPABASE_URL");
  },
  get supabasePublishableKey() {
    return required("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "NEXT_PUBLIC_SUPABASE_ANON_KEY");
  },
  get supabaseSecretKey() {
    return required("SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY");
  },
  get appUrl() {
    return read("NEXT_PUBLIC_APP_URL") ?? "http://localhost:3000";
  },
  get anthropicKey() {
    return read("ANTHROPIC_API_KEY");
  },
  get openaiKey() {
    return read("OPENAI_API_KEY");
  },
  get usdaKey() {
    return read("USDA_API_KEY");
  },
  get superAdminEmail() {
    return read("SUPER_ADMIN_EMAIL")?.toLowerCase();
  },
  get cronSecret() {
    return read("CRON_SECRET");
  },
  get vapidPublic() {
    return read("NEXT_PUBLIC_VAPID_PUBLIC_KEY");
  },
  get vapidPrivate() {
    return read("VAPID_PRIVATE_KEY");
  },
  get vapidSubject() {
    // web-push (and Apple) require a mailto: or https: URL; accept a bare email too.
    const v = read("VAPID_SUBJECT");
    if (!v) return "mailto:admin@example.com";
    if (/^(mailto:|https:\/\/)/i.test(v)) return v;
    return v.includes("@") ? `mailto:${v}` : "mailto:admin@example.com";
  },
  modelEnv(name: string) {
    return read(name);
  },
  /** Enables the deterministic mock AI provider. Never honored in production builds. */
  get mockAi() {
    return read("FUEL_MOCK_AI") === "1" && process.env.NODE_ENV !== "production";
  },
};

/**
 * Strava API application (created by the Point & Eat owner at strava.com/settings/api).
 * The integration stays dormant — shown as "not available yet" — until the
 * client id, client secret and webhook verify token are all set.
 */
export const stravaEnv = {
  get clientId() {
    return read("STRAVA_CLIENT_ID");
  },
  get clientSecret() {
    return read("STRAVA_CLIENT_SECRET");
  },
  get webhookVerifyToken() {
    return read("STRAVA_WEBHOOK_VERIFY_TOKEN");
  },
  /** Optional: id returned when the webhook subscription was created; events for other ids are ignored. */
  get webhookSubscriptionId() {
    return read("STRAVA_WEBHOOK_SUBSCRIPTION_ID");
  },
  get configured() {
    return Boolean(this.clientId && this.clientSecret && this.webhookVerifyToken);
  },
  /**
   * Days Strava-derived workouts are kept. Strava's API policy (§6.2, June 2026)
   * caps cached Strava data at 7 days; only raise this after Strava confirms in
   * writing that a longer period is allowed for your app.
   */
  get retentionDays() {
    const n = Number(read("STRAVA_RETENTION_DAYS") ?? "7");
    return Number.isFinite(n) && n >= 1 && n <= 365 ? Math.floor(n) : 7;
  },
  /** Base URLs (overridable only for automated tests against a local mock). */
  get oauthBase() {
    return (process.env.NODE_ENV !== "production" && read("STRAVA_OAUTH_BASE_URL")) || "https://www.strava.com";
  },
  get apiBase() {
    return (process.env.NODE_ENV !== "production" && read("STRAVA_API_BASE_URL")) || "https://www.strava.com/api/v3";
  },
};

/** The iPhone app's bundle ID: Sign in with Apple audience and push notification topic. */
export const APP_BUNDLE_ID = "com.pointandeat.app";

/** Apple private keys (.p8). Accepts real line breaks or \\n typed into a one-line field. */
function pem(name: string): string | undefined {
  return read(name)?.replace(/\\n/g, "\n");
}

/** Sign in with Apple: only needed to revoke access when an account is deleted. */
export const appleEnv = {
  get teamId() {
    return read("APPLE_TEAM_ID");
  },
  get signInKeyId() {
    return read("APPLE_SIGNIN_KEY_ID");
  },
  get signInPrivateKey() {
    return pem("APPLE_SIGNIN_PRIVATE_KEY");
  },
  get configured() {
    return Boolean(this.teamId && this.signInKeyId && this.signInPrivateKey);
  },
  /** Overridable only for tests against a local mock. */
  get base() {
    return (process.env.NODE_ENV !== "production" && read("APPLE_ID_BASE_URL")) || "https://appleid.apple.com";
  },
};

/** Apple push notifications for the iPhone app. */
export const apnsEnv = {
  get teamId() {
    return read("APPLE_TEAM_ID");
  },
  get keyId() {
    return read("APNS_KEY_ID");
  },
  get privateKey() {
    return pem("APNS_PRIVATE_KEY");
  },
  get configured() {
    return Boolean(this.teamId && this.keyId && this.privateKey);
  },
  host(environment: "sandbox" | "production") {
    const test = process.env.NODE_ENV !== "production" && read("APNS_BASE_URL");
    if (test) return `${test}/${environment}`;
    return environment === "sandbox" ? "https://api.sandbox.push.apple.com" : "https://api.push.apple.com";
  },
};

/** Crash reports from the website. The iPhone app has its own copy of this value in ios/App/Config. */
export const sentryConfigured = () => Boolean(read("NEXT_PUBLIC_SENTRY_DSN"));

/** Apple Health Shortcut is retired for new connections once the owner sets this (after Strava is verified). */
export const appleHealthRetired = () => read("FUEL_RETIRE_APPLE_HEALTH_SHORTCUT") === "1";

export const integrations = {
  get anthropic() {
    return Boolean(serverEnv.anthropicKey);
  },
  get openai() {
    return Boolean(serverEnv.openaiKey);
  },
  get anyAi() {
    return this.anthropic || this.openai || serverEnv.mockAi;
  },
  get usda() {
    return true; // USDA works with DEMO_KEY (very low limits) when no key is set
  },
  /** Push to installed web apps (VAPID keys). */
  get webPush() {
    return Boolean(serverEnv.vapidPublic && serverEnv.vapidPrivate);
  },
  /** Push can reach at least one kind of device: web or iPhone app. */
  get push() {
    return this.webPush || apnsEnv.configured;
  },
};

/**
 * Admin platform (admin.pointandeat.com) integrations. Every value is optional:
 * a missing key shows as "Not configured" in Settings → Integrations instead of
 * breaking a page.
 */
export const opsEnv = {
  get adminUrl() {
    return (read("NEXT_PUBLIC_ADMIN_URL") ?? "https://admin.pointandeat.com").replace(/\/$/, "");
  },
  get resendApiKey() {
    return read("RESEND_API_KEY");
  },
  get resendWebhookSecret() {
    return read("RESEND_WEBHOOK_SECRET");
  },
  get emailFrom() {
    return read("EMAIL_FROM");
  },
  get emailReplyTo() {
    return read("EMAIL_REPLY_TO");
  },
  /** Signs unsubscribe links. Falls back to a key derived from CRON_SECRET so links still work if unset. */
  get unsubscribeSecret() {
    return read("EMAIL_UNSUBSCRIBE_SECRET");
  },
  get companyPostalAddress() {
    return read("COMPANY_POSTAL_ADDRESS");
  },
  get revenuecatWebhookAuth() {
    return read("REVENUECAT_WEBHOOK_AUTH");
  },
  get revenuecatApiKey() {
    return read("REVENUECAT_API_KEY");
  },
  /** Overridable only for tests against a local mock. */
  get resendApiBase() {
    return (process.env.NODE_ENV !== "production" && read("RESEND_API_BASE_URL")) || "https://api.resend.com";
  },
  get revenuecatApiBase() {
    return (process.env.NODE_ENV !== "production" && read("REVENUECAT_API_BASE_URL")) || "https://api.revenuecat.com";
  },
};

export const opsIntegrations = {
  /** Email can be sent: API key, sender and a postal address for marketing footers. */
  get email() {
    return Boolean(opsEnv.resendApiKey && opsEnv.emailFrom);
  },
  get emailWebhook() {
    return Boolean(opsEnv.resendWebhookSecret);
  },
  get revenuecat() {
    return Boolean(opsEnv.revenuecatWebhookAuth);
  },
  get revenuecatApi() {
    return Boolean(opsEnv.revenuecatApiKey);
  },
  get push() {
    return integrations.push;
  },
  get cron() {
    return Boolean(serverEnv.cronSecret);
  },
};
