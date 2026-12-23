import { z } from "zod";
import { aiAvailability } from "@/lib/ai/run";
import { check, handler, ok, parseJson, requireUser } from "@/lib/api";
import { isValidTimeZone } from "@/lib/dates";
import { appleSubject, hasPassword } from "@/lib/apple";
import { hasAcceptedTerms } from "@/lib/consent";
import { apnsEnv, integrations, serverEnv, stravaEnv } from "@/lib/env";
import { planStatus } from "@/lib/plans";
import { createAdminClient } from "@/lib/supabase/server";

export const GET = handler(async () => {
  const { user, profile, supabase } = await requireUser();
  const [health, goals, ai, activitySettings, plan, termsNeeded] = await Promise.all([
    supabase.from("user_health_profiles").select("*").maybeSingle(),
    supabase.from("nutrition_goals").select("*").order("effective_from", { ascending: true }),
    aiAvailability(profile.id).catch(() => null),
    supabase.from("activity_settings").select("*").order("effective_from"),
    planStatus(profile.id).catch(() => null),
    // Password sign-up has the 18+ and Terms checkbox; Apple's sheet doesn't, so those people are asked in the app.
    user.app_metadata?.provider === "apple" && !user.user_metadata?.terms_accepted_at ? hasAcceptedTerms(profile.id).then((v) => !v).catch(() => false) : false,
  ]);
  return ok({
    profile,
    health: health.data ?? null,
    goals: check(goals),
    activitySettings: activitySettings.data ?? [],
    ai: ai ?? { features: {}, budgetBlocked: false, budgetResetsAt: null, consent: "unasked", maxPhotos: 3, maxRecordingSeconds: 60 },
    /** Plan and free-trial scans (remaining is null when unlimited). */
    plan: plan ?? { plan: "trial", limit: null, used: 0, remaining: null, subscription: null },
    /** Admins: unread feedback/support messages (shown as badges). */
    supportUnread: profile.role === "super_admin" ? await supportUnread() : 0,
    /** Strava's retention limit, so Home applies the same cut-off as the server. */
    stravaRetentionDays: stravaEnv.retentionDays,
    auth: {
      hasPassword: hasPassword(user),
      apple: Boolean(appleSubject(user)),
      /** Apple's Hide My Email address. */
      privateEmail: /@privaterelay\.appleid\.com$/i.test(user.email ?? ""),
      termsNeeded,
    },
    integrations: {
      push: integrations.webPush,
      nativePush: apnsEnv.configured,
      vapidPublicKey: serverEnv.vapidPublic ?? null,
      transcription: integrations.openai || serverEnv.mockAi,
    },
  });
});

const preferencesSchema = z
  .object({
    calorieDisplay: z.enum(["remaining", "consumed"]),
    logButtonAction: z.enum(["sheet", "camera"]),
    personalization: z.boolean(),
    learnFromCorrections: z.boolean(),
    training: z.object({ liftDays: z.array(z.number().int().min(0).max(6)).max(7), macros: z.boolean() }).partial(),
    /** Last answers from the Change goal flow, used to pre-fill it next time. */
    goalAnswers: z
      .object({
        dailyLife: z.enum(["sitting", "some", "on_feet", "physical"]),
        runDaysPerWeek: z.number().int().min(0).max(7),
        eatingStyle: z.enum(["balanced", "high_protein", "lower_carb"]),
        pace: z.enum(["gentle", "steady", "faster"]),
      })
      .partial(),
    adaptiveRecommendations: z.boolean(),
    installDismissed: z.boolean(),
    lastLogMethod: z.string().max(20),
    notificationsIntroSeen: z.boolean(),
    healthScore: z.boolean(),
    workoutCheckin: z.boolean(),
    weightCard: z.boolean(),
    connectCardDismissed: z.boolean(),
  })
  .partial();

const patchSchema = z.object({
  display_name: z.string().trim().min(1).max(60).optional(),
  units: z.enum(["imperial", "metric"]).optional(),
  theme: z.enum(["system", "light", "dark"]).optional(),
  timezone: z.string().max(64).refine(isValidTimeZone, "Unknown time zone").optional(),
  onboarding_completed: z.boolean().optional(),
  preferences: preferencesSchema.optional(),
});

export const PATCH = handler(async (req: Request) => {
  const { profile, supabase } = await requireUser();
  const body = await parseJson(req, patchSchema);
  const update: Record<string, unknown> = { ...body };
  if (body.preferences) {
    const prev = profile.preferences ?? {};
    update.preferences = { ...prev, ...body.preferences };
    // Nested: saving one training setting keeps the others.
    if (body.preferences.training) update.preferences = { ...(update.preferences as object), training: { ...((prev.training as object) ?? {}), ...body.preferences.training } };
  }
  const data = check(await supabase.from("profiles").update(update).eq("id", profile.id).select("*").single());
  return ok({ profile: data });
});

async function supportUnread(): Promise<number> {
  const { count } = await createAdminClient().from("support_messages").select("id", { count: "exact", head: true }).eq("status", "unread");
  return count ?? 0;
}

