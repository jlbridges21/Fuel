import "server-only";
import { LABEL_SYSTEM } from "./ai/prompts";
import { AiUnavailableError, runStructured } from "./ai/run";
import { labelSchema, type LabelAnalysis, type MealAnalysis } from "./ai/schemas";
import { estimateMeal, existingByRequest, loadUserImages, logEstimate } from "./ai/meal-flow";
import { HttpError, logAppError, type Profile } from "./api";
import { localDateOf, zonedDateTimeToUtc } from "./dates";
import { resolveLogTime } from "./meals";
import { apnsEnv } from "./env";
import type { LogMethod, MealType } from "./nutrition/types";
import { sendPush, type PushSubRow } from "./push";
import type { ScanStatus, ScanView } from "./scan-types";
import { clientFor } from "./supabase/as-user";
import { chunks } from "./supabase/all-rows";
import { createAdminClient } from "./supabase/server";

/**
 * Durable food scans. The phone hands over the photo once; everything after
 * that happens here, whether or not the app is still open.
 *
 * Safe to retry at every step:
 *  - the scan id comes from the phone, so sending it twice is one scan;
 *  - one worker at a time holds a scan (claim_scan), and a dead worker's scan is picked up again;
 *  - the AI's answer is stored before the meal is saved, so a retry never asks or charges twice;
 *  - the scan id is the meal's client_request_id, which the database allows once.
 */
export interface ScanRow {
  id: string;
  user_id: string;
  kind: "photo" | "label" | "text";
  method: LogMethod;
  status: ScanStatus;
  source: "ios" | "web";
  local_date: string;
  captured_at: string;
  timezone: string;
  backdated: boolean;
  meal_type: MealType | null;
  description: string | null;
  photo_paths: string[];
  analysis: unknown;
  entry_id: string | null;
  error_code: string | null;
  message: string | null;
  questions: string[];
  attempts: number;
  notified_at: string | null;
}

const BUCKET = "meal-photos";
const MAX_ATTEMPTS = 4;
/** Worth trying again without asking the person to do anything. */
const TRANSIENT = new Set(["provider", "rate_limited", "invalid_output"]);

/** When a meal was eaten: the moment the photo was taken, or that time of day on a past day picked by hand. */
export function scanLogTime(profile: Profile, s: Pick<ScanRow, "captured_at" | "local_date" | "timezone" | "backdated" | "meal_type">) {
  const at = new Date(s.captured_at);
  const hhmm = new Intl.DateTimeFormat("en-GB", { timeZone: s.timezone, hour: "2-digit", minute: "2-digit", hour12: false }).format(at);
  // The phone's time zone when the photo was taken, not wherever it is when the upload gets through.
  const time = resolveLogTime({ ...profile, timezone: s.timezone }, s.local_date, hhmm, s.meal_type ?? undefined);
  if (!s.backdated && localDateOf(at, s.timezone) === s.local_date) return { ...time, logged_at: at.toISOString() };
  return { ...time, logged_at: zonedDateTimeToUtc(s.local_date, hhmm, s.timezone).toISOString(), local_date: s.local_date };
}

export async function scanViews(rows: ScanRow[]): Promise<ScanView[]> {
  const admin = createAdminClient();
  const paths = rows.map((r) => r.photo_paths[0]).filter(Boolean);
  const urls = new Map<string, string>();
  if (paths.length) {
    const { data } = await admin.storage.from(BUCKET).createSignedUrls(paths, 3600);
    for (const d of data ?? []) if (d.path && d.signedUrl) urls.set(d.path, d.signedUrl);
  }
  const entryIds = rows.map((r) => r.entry_id).filter((x): x is string => Boolean(x));
  const entries = new Map<string, { name: string; confidence: ScanView["confidence"] }>();
  if (entryIds.length) {
    const { data } = await admin.from("food_entries").select("id, name, confidence").in("id", entryIds);
    for (const e of data ?? []) entries.set(e.id, { name: e.name, confidence: e.confidence });
  }
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    status: r.status,
    local_date: r.local_date,
    captured_at: r.captured_at,
    description: r.description,
    photo_url: urls.get(r.photo_paths[0]) ?? null,
    code: r.error_code,
    message: r.message,
    questions: r.questions ?? [],
    entry_id: r.entry_id,
    entry_name: r.entry_id ? entries.get(r.entry_id)?.name ?? null : null,
    confidence: r.entry_id ? entries.get(r.entry_id)?.confidence ?? null : null,
    label: r.kind === "label" && r.status === "review" ? (r.analysis as LabelAnalysis) : null,
  }));
}

export async function getScan(userId: string, id: string): Promise<ScanRow | null> {
  const { data } = await createAdminClient().from("scans").select("*").eq("id", id).eq("user_id", userId).maybeSingle();
  return data as ScanRow | null;
}

/** Scans still needing something: being worked on, or waiting for the person. */
export async function openScans(userId: string, date?: string): Promise<ScanRow[]> {
  let q = createAdminClient().from("scans").select("*").eq("user_id", userId).is("dismissed_at", null).in("status", ["queued", "processing", "review", "no_food", "failed"]);
  if (date) q = q.eq("local_date", date);
  const { data, error } = await q.order("captured_at", { ascending: false }).limit(50);
  // Before the migration has run there are simply no scans.
  return error ? [] : (data as ScanRow[]);
}

const setIfWorking = (s: ScanRow, patch: Record<string, unknown>) =>
  createAdminClient().from("scans").update(patch).eq("id", s.id).eq("status", "processing").eq("attempts", s.attempts).select("id");

/** Work through one scan, if nobody else is. Never throws. A new try starts only if it can still finish within the 60 seconds our host allows. */
export async function runScan(id: string, budgetMs = 12_000): Promise<void> {
  const started = Date.now();
  for (;;) {
    const { data, error } = await createAdminClient().rpc("claim_scan", { p_id: id });
    const scan = (data as ScanRow[] | null)?.[0];
    if (error || !scan) return;
    const again = await step(scan);
    if (again === null || Date.now() - started + again > budgetMs) return;
    await new Promise((r) => setTimeout(r, again));
  }
}

/** One attempt. Returns how long to wait before another, or null when it's settled. */
async function step(scan: ScanRow): Promise<number | null> {
  const admin = createAdminClient();
  try {
    const { data: profile } = await admin.from("profiles").select("*").eq("id", scan.user_id).maybeSingle<Profile>();
    if (!profile || profile.status === "disabled") {
      await setIfWorking(scan, { status: "failed", error_code: "account", message: "This account can't scan right now." });
      return null;
    }
    const supabase = clientFor(scan.user_id);

    // An earlier attempt may have saved the meal and stopped before writing that down.
    const saved = scan.kind === "label" ? null : await existingByRequest(supabase, scan.id);
    if (saved) {
      await finish(scan, { status: "done", entry_id: saved.id, error_code: null, message: null });
      return null;
    }

    const sizes: Record<string, number> = {};
    if (scan.kind === "label") {
      const label = (scan.analysis as LabelAnalysis | null) ?? (await readLabel(scan, profile, sizes));
      if (!label.is_nutrition_label) {
        await finish(scan, { status: "no_food", error_code: "no_label", message: "That doesn't look like a Nutrition Facts label.", questions: [], analysis: null });
      } else await finish(scan, { status: "review", analysis: label, error_code: null, message: null });
      return null;
    }

    let analysis = scan.analysis as MealAnalysis | null; // checked when it was stored
    if (!analysis) {
      const images = scan.kind === "photo" ? await loadUserImages(supabase, scan.user_id, BUCKET, scan.photo_paths, sizes) : undefined;
      analysis = await estimateMeal({ supabase, profile, feature: scan.kind, description: scan.description, images, scanId: scan.id });
      const { data: still } = await setIfWorking(scan, { analysis });
      if (!still?.length) return null; // canceled, or another worker took over
    }
    const result = await logEstimate({
      supabase,
      profile,
      requestId: scan.id,
      time: scanLogTime(profile, scan),
      method: scan.method,
      description: scan.description,
      data: analysis,
      photoPaths: scan.photo_paths.slice(0, 1),
      photoSizes: sizes,
    });
    if (result.status === "no_food") {
      await finish(scan, { status: "no_food", error_code: "no_food", message: result.message, questions: result.questions.slice(0, 3), analysis: null });
      return null;
    }
    const kept = await finish(scan, { status: "done", entry_id: result.entry.id, error_code: null, message: null });
    // Canceled in the last moment: the meal goes too.
    if (!kept && (await getScan(scan.user_id, scan.id))?.status === "canceled") await supabase.from("food_entries").update({ deleted_at: new Date().toISOString() }).eq("id", result.entry.id);
    // Extra angles were only for the analysis.
    else if (scan.photo_paths.length > 1) await admin.storage.from(BUCKET).remove(scan.photo_paths.slice(1)).catch(() => undefined);
    return null;
  } catch (e) {
    const reason = e instanceof AiUnavailableError ? e.reason : e instanceof HttpError ? e.code : "server";
    if ((TRANSIENT.has(reason) || reason === "server") && scan.attempts < MAX_ATTEMPTS) {
      const wait = reason === "rate_limited" ? 30_000 : 4_000 * scan.attempts;
      await setIfWorking(scan, { status: "queued", next_attempt_at: new Date(Date.now() + wait - 500).toISOString(), lease_until: null });
      return wait;
    }
    if (reason === "server") await logAppError("ai", "Scan failed", { userId: scan.user_id, requestId: scan.id, detail: { reason: (e as Error)?.message?.slice(0, 200) } });
    const message = e instanceof AiUnavailableError || e instanceof HttpError ? e.message : "Something went wrong while analyzing this photo.";
    await finish(scan, { status: "failed", error_code: e instanceof AiUnavailableError ? `ai_${e.reason}` : reason, message });
    return null;
  }
}

async function readLabel(scan: ScanRow, profile: Profile, sizes: Record<string, number>): Promise<LabelAnalysis> {
  const images = await loadUserImages(clientFor(scan.user_id), scan.user_id, BUCKET, scan.photo_paths.slice(0, 1), sizes);
  const { data } = await runStructured({
    feature: "label",
    userId: profile.id,
    system: LABEL_SYSTEM,
    turns: [{ role: "user", content: "Extract the nutrition facts from this label." }],
    images,
    highDetail: true,
    schema: labelSchema,
    schemaName: "nutrition_label",
    scanId: scan.id,
    useful: (d) => d.is_nutrition_label,
  });
  return data;
}

async function finish(scan: ScanRow, patch: Record<string, unknown>): Promise<boolean> {
  const { data } = await setIfWorking(scan, { ...patch, lease_until: null });
  if (!data?.length) return false;
  await notify(scan.user_id, scan.id).catch(() => undefined);
  return true;
}

/** Whether a finished scan reaches this person's iPhone as a push. If not, the app shows its own notification. */
export async function pushReaches(userId: string): Promise<boolean> {
  if (!apnsEnv.configured) return false;
  const { count } = await createAdminClient().from("push_subscriptions").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("platform", "ios");
  return Boolean(count);
}

export function scanNotification(s: Pick<ScanView, "status" | "kind" | "id" | "entry_id" | "entry_name" | "confidence" | "code">): { title: string; body: string; url: string } | null {
  if (s.status === "done" && s.entry_id) {
    const name = s.entry_name ?? "Your meal";
    return s.confidence === "low"
      ? { title: "Take a quick look", body: `We logged ${name}, but we're not sure about it.`, url: `/meal/${s.entry_id}?new=1` }
      : { title: "Meal logged", body: `${name} is in your log.`, url: `/meal/${s.entry_id}?new=1` };
  }
  if (s.status === "review") return { title: "Label ready", body: "Tell us how much you had to log it.", url: `/log/label?scan=${s.id}` };
  if (s.status === "no_food") return { title: s.kind === "label" ? "We couldn't read that label" : "No food found", body: "Open Point & Eat to try again or describe it.", url: "/" };
  if (s.status === "failed") return { title: "Your scan needs a hand", body: "Open Point & Eat to finish logging it.", url: "/" };
  return null;
}

async function notify(userId: string, id: string) {
  if (!apnsEnv.configured) return;
  const admin = createAdminClient();
  const { data: mine } = await admin.from("scans").update({ notified_at: new Date().toISOString() }).eq("id", id).eq("source", "ios").is("notified_at", null).select("*");
  if (!mine?.length) return;
  const [view] = await scanViews(mine as ScanRow[]);
  const message = scanNotification(view);
  const { data: subs } = await admin.from("push_subscriptions").select("*").eq("user_id", userId).eq("platform", "ios");
  if (message && subs?.length) await sendPush(subs as PushSubRow[], { ...message, thread: "scans", scan: id }, 6 * 3600);
}

/** Scans that are due: waiting for another try, or left behind by a worker that died. */
export async function dueScans(opts: { userId?: string; limit?: number } = {}): Promise<string[]> {
  const admin = createAdminClient();
  const now = new Date().toISOString();
  const base = () => {
    const q = admin.from("scans").select("id");
    return opts.userId ? q.eq("user_id", opts.userId) : q;
  };
  const [a, b] = await Promise.all([
    base().eq("status", "queued").lte("next_attempt_at", now).limit(opts.limit ?? 5),
    base().eq("status", "processing").lt("lease_until", now).limit(opts.limit ?? 5),
  ]);
  return [...(a.data ?? []), ...(b.data ?? [])].map((r) => r.id as string);
}

/** Ask for another go: the same photo, or a description instead of it. */
export async function retryScan(scan: ScanRow, description?: string): Promise<boolean> {
  const { data } = await createAdminClient()
    .from("scans")
    .update({
      status: "queued",
      attempts: 0,
      next_attempt_at: new Date().toISOString(),
      lease_until: null,
      analysis: null,
      error_code: null,
      message: null,
      questions: [],
      notified_at: null,
      dismissed_at: null,
      ...(description ? { kind: "text", method: "text", description } : {}),
    })
    .eq("id", scan.id)
    .eq("user_id", scan.user_id)
    .in("status", ["failed", "no_food", "review"])
    .select("id");
  return Boolean(data?.length);
}

/** Stop a scan, or refuse one that hasn't arrived yet. A meal that is already logged stays. */
export async function cancelScan(profile: Profile, id: string): Promise<ScanRow | null> {
  const admin = createAdminClient();
  const now = new Date().toISOString();
  // Leaves a marker, so an upload that is still on its way is not turned into a meal.
  await admin.from("scans").upsert(
    { id, user_id: profile.id, kind: "photo", status: "canceled", local_date: localDateOf(now, profile.timezone), captured_at: now, timezone: profile.timezone, dismissed_at: now },
    { onConflict: "id", ignoreDuplicates: true },
  );
  const { data } = await admin.from("scans").update({ status: "canceled", dismissed_at: now, analysis: null }).eq("id", id).eq("user_id", profile.id).neq("status", "done").select("*");
  const row = (data?.[0] as ScanRow | undefined) ?? (await getScan(profile.id, id));
  if (row?.status === "canceled" && row.photo_paths.length) await admin.storage.from(BUCKET).remove(row.photo_paths).catch(() => undefined);
  return row;
}

/** Old scans nobody came back to: their photos go with them. */
export async function purgeOldScans(): Promise<number> {
  const admin = createAdminClient();
  const { data } = await admin.from("scans").select("id, status, photo_paths").lt("updated_at", new Date(Date.now() - 14 * 86_400_000).toISOString()).limit(500);
  if (!data?.length) return 0;
  const photos = data.filter((s) => s.status !== "done").flatMap((s) => s.photo_paths as string[]);
  if (photos.length) await admin.storage.from(BUCKET).remove(photos);
  for (const ids of chunks(data.map((s) => s.id as string))) await admin.from("scans").delete().in("id", ids);
  return data.length;
}
