import "server-only";
import { createAdminClient } from "../../supabase/server";
import { getOpsSettings, type OpsSettings } from "../state";
import { WEEK_MS, decideGate, type GateDecision } from "./gate-math";

/**
 * Marketing frequency cap + quiet hours for one user and channel.
 * Counts this user's marketing message_log rows (not skipped/failed) in the
 * rolling 7 days; quiet hours use profiles.timezone.
 */
export async function marketingGate(userId: string, channel: "email" | "push", now: Date = new Date(), settings?: OpsSettings): Promise<GateDecision> {
  const s = settings ?? (await getOpsSettings());
  const admin = createAdminClient();
  const [{ data: countRows, error }, { data: profile }] = await Promise.all([
    admin.rpc("ops_marketing_sent_count", { p_user: userId, p_channel: channel, p_since: new Date(now.getTime() - WEEK_MS).toISOString() }),
    admin.from("profiles").select("timezone").eq("id", userId).maybeSingle(),
  ]);
  if (error) throw new Error(`Couldn't check the send cap: ${error.message}`);
  const row = (Array.isArray(countRows) ? countRows[0] : countRows) as { n?: number | string; oldest?: string | null } | null;
  return decideGate({
    now,
    sentInWindow: Number(row?.n ?? 0),
    oldestInWindow: row?.oldest ? new Date(row.oldest) : null,
    cap: channel === "email" ? s.frequencyCap.marketingEmailsPer7d : s.frequencyCap.marketingPushPer7d,
    timezone: (profile?.timezone as string | null) ?? null,
    quietHours: s.quietHours,
  });
}
