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
  get monthlyBudgetDefault() {
    const n = Number(read("MONTHLY_AI_BUDGET_USD") ?? "2");
    return Number.isFinite(n) && n > 0 ? n : 2;
  },
  modelEnv(name: string) {
    return read(name);
  },
  /** Enables the deterministic mock AI provider. Never honored in production builds. */
  get mockAi() {
    return read("FUEL_MOCK_AI") === "1" && process.env.NODE_ENV !== "production";
  },
};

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
  get push() {
    return Boolean(serverEnv.vapidPublic && serverEnv.vapidPrivate);
  },
};
