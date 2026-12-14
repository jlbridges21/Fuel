import "server-only";
import { z } from "zod";
import { createAdminClient } from "../supabase/server";

/** Small key/value store (cron cursors, last runs, ops settings) in public.ops_state. */
export async function getState<T = Record<string, unknown>>(key: string): Promise<T | null> {
  const { data, error } = await createAdminClient().from("ops_state").select("value").eq("key", key).maybeSingle();
  if (error || !data) return null;
  return data.value as T;
}

export async function setState(key: string, value: unknown): Promise<void> {
  await createAdminClient()
    .from("ops_state")
    .upsert({ key, value, updated_at: new Date().toISOString() }, { onConflict: "key" });
}

/** Record that a job ran (shown in Settings → Integrations). */
export async function markRun(job: string, detail: Record<string, unknown> = {}, error?: string | null): Promise<void> {
  const prev = (await getState<Record<string, unknown>>(`run:${job}`)) ?? {};
  await setState(`run:${job}`, {
    ...prev,
    last_run_at: new Date().toISOString(),
    ...(error ? { last_error: error.slice(0, 300), last_error_at: new Date().toISOString() } : { last_ok_at: new Date().toISOString() }),
    detail,
  });
}

export const opsSettingsSchema = z.object({
  frequencyCap: z.object({
    marketingEmailsPer7d: z.number().int().min(0).max(50),
    marketingPushPer7d: z.number().int().min(0).max(50),
    /** A capped or quiet-hours send waits at most this long, then is skipped. */
    maxDeferDays: z.number().int().min(0).max(14),
  }),
  quietHours: z.object({
    /** Local hour sends may start (inclusive) and must stop (exclusive), in the user's timezone. */
    startHour: z.number().int().min(0).max(23),
    endHour: z.number().int().min(1).max(24),
  }),
  conversionWindowDays: z.number().int().min(1).max(90),
  /** Store commission as a fraction of gross (0.15 = 15%). */
  storeFees: z.object({
    app_store: z.number().min(0).max(0.5),
    play_store: z.number().min(0).max(0.5),
    stripe: z.number().min(0).max(0.5),
    other: z.number().min(0).max(0.5),
  }),
  alerts: z.object({
    refundsPerDay: z.number().int().min(1).max(1000),
    errorsPerHour: z.number().int().min(1).max(100000),
    aiBudgetPct: z.number().int().min(1).max(200),
  }),
});
export type OpsSettings = z.infer<typeof opsSettingsSchema>;

export const DEFAULT_OPS_SETTINGS: OpsSettings = {
  frequencyCap: { marketingEmailsPer7d: 3, marketingPushPer7d: 1, maxDeferDays: 3 },
  quietHours: { startHour: 9, endHour: 20 },
  conversionWindowDays: 7,
  storeFees: { app_store: 0.15, play_store: 0.15, stripe: 0.03, other: 0 },
  alerts: { refundsPerDay: 3, errorsPerHour: 20, aiBudgetPct: 80 },
};

export async function getOpsSettings(): Promise<OpsSettings> {
  const stored = await getState<Partial<OpsSettings>>("settings");
  const merged = {
    ...DEFAULT_OPS_SETTINGS,
    ...(stored ?? {}),
    frequencyCap: { ...DEFAULT_OPS_SETTINGS.frequencyCap, ...(stored?.frequencyCap ?? {}) },
    quietHours: { ...DEFAULT_OPS_SETTINGS.quietHours, ...(stored?.quietHours ?? {}) },
    storeFees: { ...DEFAULT_OPS_SETTINGS.storeFees, ...(stored?.storeFees ?? {}) },
    alerts: { ...DEFAULT_OPS_SETTINGS.alerts, ...(stored?.alerts ?? {}) },
  };
  const parsed = opsSettingsSchema.safeParse(merged);
  return parsed.success ? parsed.data : DEFAULT_OPS_SETTINGS;
}

export async function saveOpsSettings(s: OpsSettings): Promise<void> {
  await setState("settings", opsSettingsSchema.parse(s));
}
