import "server-only";
import { AI_CONSENT_VERSION, TERMS_VERSION, type AiConsentState } from "./consent-info";
import { createAdminClient } from "./supabase/server";

export { AI_CONSENT_REQUIRED_MESSAGE, AI_CONSENT_VERSION } from "./consent-info";

export type ConsentKind = "ai_processing" | "terms";

async function latest(userId: string, kind: ConsentKind): Promise<{ version: string; granted: boolean } | null> {
  const { data, error } = await createAdminClient().from("user_consents").select("version, granted").eq("user_id", userId).eq("kind", kind).order("id", { ascending: false }).limit(1).maybeSingle();
  // Fails closed: without a readable record, nothing is sent to an AI provider.
  if (error) throw new Error(`user_consents: ${error.message}`);
  return data;
}

/** This person's current choice about AI processing. A grant for an older version counts as not asked yet. */
export async function aiConsent(userId: string): Promise<AiConsentState> {
  const row = await latest(userId, "ai_processing");
  if (!row) return "unasked";
  if (!row.granted) return "declined";
  return row.version === AI_CONSENT_VERSION ? "granted" : "unasked";
}

export async function hasAcceptedTerms(userId: string): Promise<boolean> {
  return Boolean((await latest(userId, "terms"))?.granted);
}

/** Appends a record; the newest one is the current choice, older ones are the history. */
export async function recordConsent(userId: string, kind: ConsentKind, granted: boolean, source: "web" | "ios") {
  const { error } = await createAdminClient()
    .from("user_consents")
    .insert({ user_id: userId, kind, granted, source, version: kind === "terms" ? TERMS_VERSION : AI_CONSENT_VERSION });
  if (error) throw new Error(`user_consents: ${error.message}`);
}
