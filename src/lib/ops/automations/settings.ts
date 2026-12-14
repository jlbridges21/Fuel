import { z } from "zod";

/**
 * Flow-level settings (automation_flows.settings / automation_flow_versions.settings).
 * Pure and client-safe.
 *  - goal: reaching this event within window_days of entering exits the user as goal_met.
 *  - reentry: "once" ever, or again "after_days" N days since their last entry.
 *  - audience_segment_id: only users in this saved segment (checked at enrollment).
 *  - apply_caps: marketing sends respect frequency caps + quiet hours.
 */
const eventNameLoose = z.string().max(60);

export const flowSettingsSchema = z.object({
  goal: z
    .object({ event: eventNameLoose, window_days: z.number().int().min(1).max(90) })
    .nullable()
    .default(null),
  reentry: z
    .object({ mode: z.enum(["once", "after_days"]), days: z.number().int().min(1).max(3650).optional() })
    .default({ mode: "once" }),
  audience_segment_id: z.string().uuid().nullable().default(null),
  apply_caps: z.boolean().default(true),
});
export type FlowSettings = {
  goal: { event: string; window_days: number } | null;
  reentry: { mode: "once" | "after_days"; days?: number };
  audience_segment_id: string | null;
  apply_caps: boolean;
};

export const DEFAULT_SETTINGS: FlowSettings = { goal: null, reentry: { mode: "once" }, audience_segment_id: null, apply_caps: true };

export function parseSettings(raw: unknown): FlowSettings {
  const r = flowSettingsSchema.safeParse(raw ?? {});
  return r.success ? (r.data as FlowSettings) : DEFAULT_SETTINGS;
}


export interface PriorEnrollment {
  entered_at: string | Date;
  status: string;
}

/**
 * Re-entry policy. `latest` is the user's most recent enrollment in this flow
 * (any status). An active enrollment always blocks a new one.
 */
export function reentryAllowed(policy: FlowSettings["reentry"], latest: PriorEnrollment | null, now: Date): { allowed: true } | { allowed: false; reason: "already_enrolled" | "reentry_blocked" } {
  if (!latest) return { allowed: true };
  if (latest.status === "active") return { allowed: false, reason: "already_enrolled" };
  if (policy.mode === "once") return { allowed: false, reason: "reentry_blocked" };
  const days = policy.days ?? 30;
  const since = now.getTime() - new Date(latest.entered_at).getTime();
  return since >= days * 86_400_000 ? { allowed: true } : { allowed: false, reason: "reentry_blocked" };
}
