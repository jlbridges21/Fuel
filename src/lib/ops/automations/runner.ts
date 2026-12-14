import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ruleRequirements, eventKey, type EvalContext, type RuleGroup, type UserFacts } from "../conditions";
import { checkMarketingGate, sendEmail, sendPush, type SendResult } from "../messaging/send";
import { getOpsSettings, getState, setState } from "../state";
import { createAdminClient } from "../../supabase/server";
import { afterSend, goalReached, idempotencyKey, MAX_STEPS_PER_PASS, sendStatusOf, step, type EngineAction, type EngineInput, type GateAnswer } from "./engine";
import { findTrigger, isSweepTrigger, nodeById, parseGraph, triggerMatchesEvent, type FlowGraph, type TriggerNode } from "./graph";
import { parseSettings, reentryAllowed, type FlowSettings } from "./settings";

/**
 * The automation engine's I/O half (called by GET /api/cron/automations):
 * refresh facts, enroll from new events and sweep triggers, then advance due
 * enrollments with the pure step() function from engine.ts.
 */

type Admin = SupabaseClient;

export interface RunCounts {
  factsRefreshed: boolean;
  eventsRead: number;
  enrolled: number;
  swept: number;
  woke: number;
  claimed: number;
  steps: number;
  sent: number;
  deferred: number;
  skipped: number;
  completed: number;
  goalMet: number;
  exited: number;
  failed: number;
  errors: number;
}

export function emptyCounts(): RunCounts {
  return { factsRefreshed: false, eventsRead: 0, enrolled: 0, swept: 0, woke: 0, claimed: 0, steps: 0, sent: 0, deferred: 0, skipped: 0, completed: 0, goalMet: 0, exited: 0, failed: 0, errors: 0 };
}

export const CURSOR_KEY = "automations_cursor";
const FACTS_KEY = "user_facts_refreshed";
const FACTS_EVERY_MS = 10 * 60_000;
const EVENT_BATCH = 1000;
/** Events older than this never trigger a flow (protects against backfills/replays). */
const EVENT_MAX_AGE_MS = 2 * 86_400_000;
const CLAIM_BATCH = 50;
const LEASE_SECONDS = 120;
const ERROR_BACKOFF_MS = 15 * 60_000;

// ---- Flow runtime cache ---------------------------------------------------------------

export interface FlowRuntime {
  flowId: string;
  versionId: string;
  graph: FlowGraph;
  settings: FlowSettings;
  trigger: TriggerNode | null;
}

export async function loadActiveFlows(admin: Admin): Promise<FlowRuntime[]> {
  const { data: flows, error } = await admin.from("automation_flows").select("id, published_version_id").eq("status", "active").not("published_version_id", "is", null);
  if (error || !flows?.length) return [];
  const ids = flows.map((f) => f.published_version_id as string);
  const { data: versions } = await admin.from("automation_flow_versions").select("id, flow_id, graph, settings").in("id", ids);
  const out: FlowRuntime[] = [];
  for (const v of versions ?? []) {
    const graph = parseGraph(v.graph);
    if (!graph) continue;
    out.push({ flowId: v.flow_id, versionId: v.id, graph, settings: parseSettings(v.settings), trigger: findTrigger(graph) });
  }
  return out;
}

class VersionCache {
  private versions = new Map<string, { graph: FlowGraph; settings: FlowSettings } | null>();
  private templates = new Map<string, { category: "marketing" | "transactional" } | null>();
  private segments = new Map<string, RuleGroup | null>();
  constructor(private admin: Admin) {}

  async version(id: string) {
    if (!this.versions.has(id)) {
      const { data } = await this.admin.from("automation_flow_versions").select("graph, settings").eq("id", id).maybeSingle();
      const graph = data ? parseGraph(data.graph) : null;
      this.versions.set(id, graph ? { graph, settings: parseSettings(data!.settings) } : null);
    }
    return this.versions.get(id)!;
  }

  async template(id: string): Promise<{ category: "marketing" | "transactional" } | null> {
    if (!this.templates.has(id)) {
      const ok = /^[0-9a-f-]{36}$/i.test(id);
      const { data } = ok ? await this.admin.from("email_templates").select("category, archived").eq("id", id).maybeSingle() : { data: null };
      this.templates.set(id, data && !data.archived ? { category: data.category === "transactional" ? "transactional" : "marketing" } : null);
    }
    return this.templates.get(id)!;
  }

  async segmentRules(id: string): Promise<RuleGroup | null> {
    if (!this.segments.has(id)) {
      const { data } = await this.admin.from("saved_segments").select("rules").eq("id", id).maybeSingle();
      this.segments.set(id, (data?.rules as RuleGroup) ?? null);
    }
    return this.segments.get(id)!;
  }
}

// ---- Enrollment ------------------------------------------------------------------------

export interface EnrollOutcome {
  enrolled: boolean;
  enrollmentId?: string;
  reason?: string;
}

/** Enroll one user into a flow runtime (re-entry + audience enforced unless manual). */
export async function enrollInto(
  admin: Admin,
  flow: FlowRuntime,
  userId: string,
  opts: { reason: "manual" | "trigger"; triggerEventId?: number; segmentRules?: (id: string) => Promise<RuleGroup | null> },
): Promise<EnrollOutcome> {
  if (!flow.trigger) return { enrolled: false, reason: "no_trigger" };
  const { data: profile } = await admin.from("profiles").select("status").eq("id", userId).maybeSingle();
  if (!profile) return { enrolled: false, reason: "no_user" };
  if (profile.status !== "active") return { enrolled: false, reason: "disabled" };

  const { data: latest } = await admin
    .from("automation_enrollments")
    .select("entered_at, status")
    .eq("flow_id", flow.flowId)
    .eq("user_id", userId)
    .order("entered_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const now = new Date();
  if (opts.reason === "manual") {
    if (latest?.status === "active") return { enrolled: false, reason: "already_enrolled" };
  } else {
    const r = reentryAllowed(flow.settings.reentry, latest ?? null, now);
    if (!r.allowed) return { enrolled: false, reason: r.reason };
    if (flow.settings.audience_segment_id) {
      const rules = opts.segmentRules
        ? await opts.segmentRules(flow.settings.audience_segment_id)
        : ((await admin.from("saved_segments").select("rules").eq("id", flow.settings.audience_segment_id).maybeSingle()).data?.rules as RuleGroup | undefined) ?? null;
      if (!rules) return { enrolled: false, reason: "audience" };
      const { data: match, error } = await admin.rpc("ops_user_matches", { p_user: userId, p_rules: rules });
      if (error || !match) return { enrolled: false, reason: "audience" };
    }
  }

  const { data, error } = await admin
    .from("automation_enrollments")
    .insert({
      flow_id: flow.flowId,
      version_id: flow.versionId,
      user_id: userId,
      status: "active",
      current_node: flow.trigger.id,
      next_run_at: now.toISOString(),
      context: { node_entered_at: now.toISOString(), source: opts.reason },
      trigger_event_id: opts.triggerEventId ?? null,
    })
    .select("id")
    .single();
  if (error) {
    if (error.code === "23505") return { enrolled: false, reason: "already_enrolled" };
    throw Object.assign(new Error(error.message), { code: error.code });
  }
  return { enrolled: true, enrollmentId: data.id as string };
}

// ---- Cron phases -----------------------------------------------------------------------

export async function refreshFactsIfDue(admin: Admin, now = Date.now()): Promise<boolean> {
  const st = await getState<{ at?: string }>(FACTS_KEY);
  const last = st?.at ? Date.parse(st.at) : 0;
  if (now - last < FACTS_EVERY_MS) return false;
  const { error } = await admin.rpc("ops_refresh_user_facts");
  if (error) console.error("[automations] facts refresh failed", error.code);
  return !error;
}

interface EventRow {
  id: number;
  user_id: string | null;
  name: string;
  props: Record<string, unknown> | null;
  occurred_at: string;
  source: string;
}

/** Read new events after the cursor; enroll into matching event-triggered flows and wake waiting enrollments. */
export async function processNewEvents(admin: Admin, flows: FlowRuntime[], deadline: number, counts: RunCounts, cache?: VersionCache): Promise<void> {
  const st = await getState<{ id?: number }>(CURSOR_KEY);
  if (!st || typeof st.id !== "number") {
    // First run: start from now. Never replay history.
    const { data } = await admin.from("events").select("id").order("id", { ascending: false }).limit(1).maybeSingle();
    await setState(CURSOR_KEY, { id: Number(data?.id ?? 0), initialized_at: new Date().toISOString() });
    return;
  }
  let cursor = st.id;
  const eventFlows = flows.filter((f) => f.trigger && !isSweepTrigger(f.trigger.data));
  const segRules = cache ? (id: string) => cache.segmentRules(id) : undefined;

  while (Date.now() < deadline - 5_000) {
    const { data, error } = await admin.from("events").select("id, user_id, name, props, occurred_at, source").gt("id", cursor).order("id", { ascending: true }).limit(EVENT_BATCH);
    if (error || !data?.length) break;
    const rows = data as EventRow[];
    counts.eventsRead += rows.length;
    const fresh = Date.now() - EVENT_MAX_AGE_MS;

    for (const ev of rows) {
      if (Date.now() > deadline - 3_000) break;
      cursor = ev.id;
      if (!ev.user_id || ev.source === "backfill" || Date.parse(ev.occurred_at) < fresh) continue;
      for (const f of eventFlows) {
        if (!triggerMatchesEvent(f.trigger!.data, ev)) continue;
        try {
          const r = await enrollInto(admin, f, ev.user_id, { reason: "trigger", triggerEventId: ev.id, segmentRules: segRules });
          if (r.enrolled) counts.enrolled++;
        } catch (e) {
          counts.errors++;
          console.error("[automations] enroll failed", (e as Error).message?.slice(0, 120));
        }
      }
    }
    await wakeWaiting(admin, rows.filter((r) => r.id <= cursor), counts);
    await setState(CURSOR_KEY, { id: cursor, updated_at: new Date().toISOString() });
    if (rows.length < EVENT_BATCH || cursor !== rows[rows.length - 1].id) break;
  }
}

/** Enrollments waiting for an event ("until_event") that just happened run now instead of at their timeout. */
async function wakeWaiting(admin: Admin, rows: EventRow[], counts: RunCounts): Promise<void> {
  const users = [...new Set(rows.map((r) => r.user_id).filter((u): u is string => !!u))];
  for (let i = 0; i < users.length; i += 200) {
    const chunk = users.slice(i, i + 200);
    const { data } = await admin.from("automation_enrollments").select("id, user_id, waiting_for").eq("status", "active").not("waiting_for", "is", null).in("user_id", chunk);
    const wake: string[] = [];
    for (const en of data ?? []) {
      const w = en.waiting_for as { event?: string; since?: string } | null;
      if (!w?.event) continue;
      const since = w.since ? Date.parse(w.since) : 0;
      if (rows.some((r) => r.user_id === en.user_id && r.name === w.event && Date.parse(r.occurred_at) >= since)) wake.push(en.id);
    }
    if (wake.length) {
      await admin.from("automation_enrollments").update({ next_run_at: new Date().toISOString() }).in("id", wake).eq("status", "active");
      counts.woke += wake.length;
    }
  }
}

/** Segment / inactivity / onboarding / renewal triggers, evaluated in SQL each run. */
export async function processSweeps(admin: Admin, flows: FlowRuntime[], deadline: number, counts: RunCounts, cache?: VersionCache): Promise<void> {
  const segRules = cache ? (id: string) => cache.segmentRules(id) : undefined;
  for (const f of flows) {
    if (!f.trigger || !isSweepTrigger(f.trigger.data)) continue;
    if (Date.now() > deadline - 10_000) return;
    const { data, error } = await admin.rpc("ops_automation_sweep_candidates", { p_flow: f.flowId, p_limit: 200 });
    if (error) {
      counts.errors++;
      console.error("[automations] sweep failed", error.code);
      continue;
    }
    for (const row of (data ?? []) as Array<{ user_id: string }>) {
      if (Date.now() > deadline - 5_000) return;
      try {
        const r = await enrollInto(admin, f, row.user_id, { reason: "trigger", segmentRules: segRules });
        if (r.enrolled) {
          counts.enrolled++;
          counts.swept++;
        }
      } catch {
        counts.errors++;
      }
    }
  }
}

// ---- Advancing enrollments ---------------------------------------------------------------

interface EnrollmentRow {
  id: string;
  flow_id: string;
  version_id: string;
  user_id: string;
  status: string;
  current_node: string | null;
  context: EnrollmentContext | null;
  path: string[] | null;
  entered_at: string;
}

export interface EnrollmentContext {
  node_entered_at?: string;
  /** Per send key (node id, or node id + "#fallback"): current attempt. */
  attempts?: Record<string, number>;
  /** Per send key: when it was first deferred. */
  deferred?: Record<string, string>;
  /** Push nodes with a fallback: when the push went out. */
  push?: Record<string, { sent_at: string; message_id?: string | null }>;
  source?: string;
  [k: string]: unknown;
}

export async function processDueEnrollments(admin: Admin, deadline: number, counts: RunCounts, cache = new VersionCache(admin)): Promise<void> {
  const ops = await getOpsSettings();
  while (Date.now() < deadline - 8_000) {
    const { data, error } = await admin.rpc("ops_claim_due_enrollments", { p_limit: CLAIM_BATCH, p_lease_seconds: LEASE_SECONDS });
    if (error) {
      counts.errors++;
      console.error("[automations] claim failed", error.code);
      return;
    }
    const rows = (data ?? []) as EnrollmentRow[];
    if (!rows.length) return;
    counts.claimed += rows.length;
    // Small parallelism keeps us well inside provider rate limits.
    for (let i = 0; i < rows.length; i += 5) {
      await Promise.all(rows.slice(i, i + 5).map((r) => advanceOne(admin, r, cache, ops.frequencyCap.maxDeferDays, counts)));
      if (Date.now() > deadline - 4_000) {
        // Unprocessed rows keep their lease and are picked up on the next run.
        return;
      }
    }
    if (rows.length < CLAIM_BATCH) return;
  }
}

async function advanceOne(admin: Admin, row: EnrollmentRow, cache: VersionCache, maxDeferDays: number, counts: RunCounts): Promise<void> {
  try {
    await advanceEnrollment(admin, row, cache, maxDeferDays, counts);
  } catch (e) {
    counts.errors++;
    console.error("[automations] advance failed", (e as Error).message?.slice(0, 160));
    await admin
      .from("automation_enrollments")
      .update({ next_run_at: new Date(Date.now() + ERROR_BACKOFF_MS).toISOString() })
      .eq("id", row.id)
      .eq("status", "active");
  }
}

async function recordStep(admin: Admin, row: EnrollmentRow, nodeId: string, attempt: number, outcome: string, branch: string | null, detail: Record<string, unknown>) {
  const { error } = await admin
    .from("automation_step_runs")
    .upsert(
      { enrollment_id: row.id, flow_id: row.flow_id, node_id: nodeId, attempt, outcome: outcome.slice(0, 50), branch, detail },
      { onConflict: "enrollment_id,node_id,attempt", ignoreDuplicates: true },
    );
  if (error) console.error("[automations] step run insert failed", error.code);
}

async function factsFor(admin: Admin, userId: string): Promise<UserFacts | null> {
  const { data } = await admin.rpc("user_facts_for", { p_user: userId });
  const row = Array.isArray(data) ? data[0] : data;
  return (row as UserFacts) ?? null;
}

async function countEvents(admin: Admin, userId: string, name: string, sinceIso: string | null): Promise<number> {
  let q = admin.from("events").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("name", name);
  if (sinceIso) q = q.gte("occurred_at", sinceIso);
  const { count } = await q;
  return count ?? 0;
}

/** Fetch everything the rules need (event counts, since-entry events, segments, previous message). */
export async function buildEvalContext(
  admin: Admin,
  rules: RuleGroup[],
  facts: UserFacts,
  userId: string,
  opts: { enteredAt?: string | null; enrollmentId?: string | null; now?: Date } = {},
): Promise<EvalContext> {
  const now = opts.now ?? new Date();
  const ctx: EvalContext = { facts, eventCounts: {}, enrollmentEvents: {}, segments: {}, previousMessage: null, now };
  const seenEv = new Set<string>();
  const seenEnr = new Set<string>();
  const seenSeg = new Set<string>();
  let needPrev = false;
  for (const rule of rules) {
    const req = ruleRequirements(rule);
    for (const ev of req.events) {
      const k = eventKey(ev.event, ev.withinDays);
      if (seenEv.has(k)) continue;
      seenEv.add(k);
      const since = ev.withinDays ? new Date(now.getTime() - ev.withinDays * 86_400_000).toISOString() : null;
      ctx.eventCounts[k] = await countEvents(admin, userId, ev.event, since);
    }
    for (const name of req.enrollmentEvents) {
      if (seenEnr.has(name)) continue;
      seenEnr.add(name);
      ctx.enrollmentEvents![name] = opts.enteredAt ? await countEvents(admin, userId, name, opts.enteredAt) : 0;
    }
    for (const seg of req.segments) {
      if (seenSeg.has(seg)) continue;
      seenSeg.add(seg);
      const { data, error } = await admin.rpc("ops_user_matches", { p_user: userId, p_rules: { type: "segment", segment_id: seg } });
      ctx.segments![seg] = !error && Boolean(data);
    }
    needPrev ||= req.previousMessage;
  }
  if (needPrev && opts.enrollmentId) {
    const { data } = await admin.from("message_log").select("status, opened_at, clicked_at").eq("enrollment_id", opts.enrollmentId).order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (data) ctx.previousMessage = { opened: Boolean(data.opened_at) || data.status === "opened" || data.status === "clicked", clicked: Boolean(data.clicked_at) || data.status === "clicked" };
  }
  return ctx;
}

async function advanceEnrollment(admin: Admin, row: EnrollmentRow, cache: VersionCache, maxDeferDays: number, counts: RunCounts): Promise<void> {
  const version = await cache.version(row.version_id);
  const ctx: EnrollmentContext = { ...(row.context ?? {}) };
  ctx.attempts ??= {};
  ctx.deferred ??= {};
  ctx.push ??= {};
  const path = [...(row.path ?? [])];
  let current = row.current_node;
  let status: "active" | "completed" | "goal_met" | "exited" | "failed" = "active";
  let exitReason: string | null = null;
  let nextRunAt: string | null = null;
  let waitingFor: unknown = null;

  const finish = async () => {
    const done = status !== "active";
    const { error } = await admin
      .from("automation_enrollments")
      .update({
        status,
        current_node: current,
        context: ctx,
        path,
        next_run_at: done ? null : (nextRunAt ?? new Date().toISOString()),
        waiting_for: done ? null : waitingFor,
        completed_at: done ? new Date().toISOString() : null,
        exit_reason: exitReason,
      })
      .eq("id", row.id)
      .eq("status", "active");
    if (error) throw Object.assign(new Error(error.message), { code: error.code });
    if (status === "completed") counts.completed++;
    else if (status === "goal_met") counts.goalMet++;
    else if (status === "exited") counts.exited++;
    else if (status === "failed") counts.failed++;
  };

  if (!version) {
    status = "failed";
    exitReason = "version_missing";
    return finish();
  }
  const { graph, settings } = version;
  const facts = await factsFor(admin, row.user_id);
  if (!facts) {
    status = "exited";
    exitReason = "user_missing";
    return finish();
  }
  const timezone = typeof facts.timezone === "string" && facts.timezone ? facts.timezone : "UTC";
  const enteredAt = new Date(row.entered_at);

  // Goal: first goal event since entering, inside the window.
  let goalMet = false;
  if (settings.goal) {
    const { data } = await admin
      .from("events")
      .select("occurred_at")
      .eq("user_id", row.user_id)
      .eq("name", settings.goal.event)
      .gte("occurred_at", row.entered_at)
      .order("occurred_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    goalMet = goalReached(settings, enteredAt, data ? new Date(data.occurred_at) : null);
  }

  for (let i = 0; i < MAX_STEPS_PER_PASS; i++) {
    const now = new Date();
    const node = nodeById(graph, current);
    const nodeEnteredAt = ctx.node_entered_at ? new Date(ctx.node_entered_at) : now;
    const input: EngineInput = {
      graph,
      nodeId: current ?? "",
      now,
      enteredAt,
      nodeEnteredAt,
      timezone,
      settings,
      maxDeferDays,
      userDisabled: facts.status === "disabled",
      goalMet,
    };
    let sendKey = current ?? "";
    if (node?.type === "branch") {
      input.evalCtx = await buildEvalContext(
        admin,
        node.data.branches.map((b) => b.rule),
        facts,
        row.user_id,
        { enteredAt: row.entered_at, enrollmentId: row.id, now },
      );
    } else if (node?.type === "wait" && node.data.kind === "until_event") {
      input.waitEventCount = await countEvents(admin, row.user_id, node.data.event, nodeEnteredAt.toISOString());
    } else if (node?.type === "send_email") {
      input.templateCategory = node.data.template_id ? ((await cache.template(node.data.template_id))?.category ?? null) : null;
    } else if (node?.type === "send_push") {
      const ps = ctx.push![node.id];
      if (ps) {
        sendKey = `${node.id}#fallback`;
        let clicked = false;
        if (ps.message_id) {
          const { data } = await admin.from("message_log").select("clicked_at, status").eq("id", ps.message_id).maybeSingle();
          clicked = Boolean(data?.clicked_at) || data?.status === "clicked";
        }
        input.pushState = { sentAt: new Date(ps.sent_at), clicked };
        const fb = node.data.fallback_email_template_id;
        input.templateCategory = fb ? ((await cache.template(fb))?.category ?? null) : null;
      }
    }
    const attempt = ctx.attempts![sendKey] ?? 1;
    input.attempt = attempt;
    input.deferredSince = ctx.deferred![sendKey] ? new Date(ctx.deferred![sendKey]) : null;

    let action: EngineAction = step(input);
    if (action.kind === "send" && action.needsGate) {
      let gate: GateAnswer;
      try {
        gate = await checkMarketingGate(row.user_id, action.channel, now);
      } catch {
        // Gate unavailable: hold the send briefly rather than bypass caps.
        gate = { allowed: false, reason: "capped", retryAt: new Date(now.getTime() + ERROR_BACKOFF_MS) };
      }
      action = step({ ...input, gate });
    }
    counts.steps++;

    if (action.kind === "send") {
      const fallback = Boolean(action.fallback);
      const flowRef = { flowId: row.flow_id, versionId: row.version_id, enrollmentId: row.id, nodeId: current! };
      const key = idempotencyKey(row.id, current!, attempt, fallback);
      let result: SendResult;
      try {
        result =
          action.channel === "email"
            ? await sendEmail({ userId: row.user_id, templateId: action.templateId!, category: action.category, flow: flowRef, idempotencyKey: key })
            : await sendPush({ userId: row.user_id, title: action.push!.title, body: action.push!.body, url: action.push!.url, category: action.category, flow: flowRef, idempotencyKey: key });
      } catch (e) {
        result = { status: "failed", error: (e as Error).message?.slice(0, 200) };
      }
      const sendStatus = sendStatusOf(result);
      await recordStep(admin, row, sendKey, attempt, fallback ? `fallback_${sendStatus}` : sendStatus, null, {
        channel: action.channel,
        message_id: result.messageId ?? null,
        skip_reason: result.skipReason ?? null,
        error: result.error ?? null,
      });
      if (sendStatus === "sent") counts.sent++;
      else if (sendStatus === "skipped") counts.skipped++;
      delete ctx.deferred![sendKey];
      if (sendStatus === "failed") ctx.attempts![sendKey] = attempt + 1;
      const next = afterSend(graph, current!, sendStatus, { now, fallback, attempt });
      if (next.kind === "wait_until") {
        if (node?.type === "send_push" && sendStatus === "sent" && !fallback) ctx.push![current!] = { sent_at: now.toISOString(), message_id: result.messageId ?? null };
        nextRunAt = next.at.toISOString();
        waitingFor = null;
        return finish();
      }
      if (next.kind === "advance") {
        path.push(current!);
        current = next.to;
        ctx.node_entered_at = now.toISOString();
        continue;
      }
      if (next.kind === "exit") {
        status = next.status;
        exitReason = next.reason;
        return finish();
      }
      return finish();
    }

    switch (action.kind) {
      case "advance": {
        const branchHandle = node?.type === "branch" ? action.handle : null;
        await recordStep(admin, row, node?.type === "send_push" && ctx.push![node.id] ? `${node.id}#fallback` : current!, attempt, action.outcome, branchHandle, {
          explain: action.explain.slice(0, 300),
          ...(action.branch ? { label: action.branch } : {}),
        });
        if (action.outcome === "skipped" || action.outcome === "fallback_skipped") counts.skipped++;
        delete ctx.deferred![sendKey];
        path.push(current!);
        current = action.to;
        ctx.node_entered_at = now.toISOString();
        continue;
      }
      case "wait_until":
        nextRunAt = action.at.toISOString();
        waitingFor = action.waitingFor ?? null;
        return finish();
      case "defer":
        ctx.deferred![sendKey] ??= now.toISOString();
        nextRunAt = action.until.toISOString();
        waitingFor = null;
        counts.deferred++;
        return finish();
      case "exit": {
        if (node && action.reason === "exit") {
          await recordStep(admin, row, node.id, 1, "completed", null, {});
          path.push(node.id);
        }
        status = action.status;
        exitReason = action.reason;
        return finish();
      }
    }
  }
  // Ran out of steps for this pass: continue on the next run.
  nextRunAt = new Date().toISOString();
  return finish();
}

// ---- Entry point -------------------------------------------------------------------------

/** One cron pass. `deadline` is an absolute epoch-ms. */
export async function runAutomations(deadline: number): Promise<RunCounts> {
  const admin = createAdminClient();
  const counts = emptyCounts();
  counts.factsRefreshed = await refreshFactsIfDue(admin);
  const flows = await loadActiveFlows(admin);
  const cache = new VersionCache(admin);
  await processNewEvents(admin, flows, Math.min(deadline, Date.now() + 20_000), counts, cache);
  await processSweeps(admin, flows, Math.min(deadline, Date.now() + 15_000), counts, cache);
  await processDueEnrollments(admin, deadline, counts, cache);
  return counts;
}

export { VersionCache };
