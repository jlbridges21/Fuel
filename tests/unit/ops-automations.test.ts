import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { afterSend, goalReached, idempotencyKey, sendStatusOf, step, type EngineInput } from "@/lib/ops/automations/engine";
import { triggerMatchesEvent, type FlowGraph, type FlowNode } from "@/lib/ops/automations/graph";
import { SEED_FLOWS, SEED_TEMPLATE_KEYS } from "@/lib/ops/automations/seeds";
import { DEFAULT_SETTINGS, reentryAllowed, type FlowSettings } from "@/lib/ops/automations/settings";
import { nextLocalTime } from "@/lib/ops/automations/time";
import { validateFlow } from "@/lib/ops/automations/validate";
import { walkFlow } from "@/lib/ops/automations/walk";

const TPL = "11111111-1111-4111-8111-111111111111";
const TPL_TX = "22222222-2222-4222-8222-222222222222";
const templateIds = new Set([TPL, TPL_TX]);
const at = (iso: string) => new Date(iso);
const pos = { x: 0, y: 0 };

function linear(...nodes: FlowNode[]): FlowGraph {
  const edges = nodes.slice(0, -1).map((n, i) => ({ id: `e${i}`, source: n.id, sourceHandle: "out", target: nodes[i + 1].id }));
  return { nodes, edges };
}
const trigger: FlowNode = { id: "t", type: "trigger", position: pos, data: { kind: "signed_up" } };
const exitNode: FlowNode = { id: "x", type: "exit", position: pos, data: {} };
const email = (id = "m", template_id = TPL): FlowNode => ({ id, type: "send_email", position: pos, data: { template_id } });

function input(graph: FlowGraph, nodeId: string, over: Partial<EngineInput> = {}): EngineInput {
  return {
    graph,
    nodeId,
    now: at("2026-12-14T12:00:00Z"),
    enteredAt: at("2026-12-14T12:00:00Z"),
    nodeEnteredAt: at("2026-12-14T12:00:00Z"),
    timezone: "UTC",
    settings: DEFAULT_SETTINGS,
    maxDeferDays: 3,
    ...over,
  };
}

describe("validateFlow", () => {
  it("accepts a minimal complete flow", () => {
    expect(validateFlow(linear(trigger, email(), exitNode), DEFAULT_SETTINGS, { templateIds })).toEqual([]);
  });

  it("requires exactly one trigger", () => {
    const none = validateFlow(linear(email(), exitNode), DEFAULT_SETTINGS);
    expect(none.some((p) => /Add a trigger/.test(p.message))).toBe(true);
    const two: FlowGraph = linear(trigger, exitNode);
    two.nodes.push({ id: "t2", type: "trigger", position: pos, data: { kind: "signed_up" } }, { id: "x2", type: "exit", position: pos, data: {} });
    two.edges.push({ id: "e9", source: "t2", sourceHandle: "out", target: "x2" });
    expect(validateFlow(two, DEFAULT_SETTINGS).some((p) => p.nodeId === "t2" && /only have one trigger/.test(p.message))).toBe(true);
  });

  it("flags orphan nodes", () => {
    const g = linear(trigger, exitNode);
    g.nodes.push({ id: "lost", type: "exit", position: pos, data: {} });
    expect(validateFlow(g, DEFAULT_SETTINGS)).toEqual([{ nodeId: "lost", message: expect.stringMatching(/can't be reached/) }]);
  });

  it("flags dangling handles (every path must end in Exit)", () => {
    const g = linear(trigger, email());
    expect(validateFlow(g, DEFAULT_SETTINGS, { templateIds }).some((p) => p.nodeId === "m" && /must end in Exit/.test(p.message))).toBe(true);
    const wait: FlowNode = { id: "w", type: "wait", position: pos, data: { kind: "until_event", event: "app_opened", timeout: { amount: 1, unit: "days" } } };
    const g2: FlowGraph = { nodes: [trigger, wait, exitNode], edges: [{ id: "a", source: "t", target: "w" }, { id: "b", source: "w", sourceHandle: "happened", target: "x" }] };
    expect(validateFlow(g2, DEFAULT_SETTINGS).map((p) => p.message)).toEqual([expect.stringMatching(/"Timed out" path isn't connected/)]);
  });

  it("flags cycles", () => {
    const w1: FlowNode = { id: "w1", type: "wait", position: pos, data: { kind: "duration", amount: 1, unit: "days" } };
    const w2: FlowNode = { id: "w2", type: "wait", position: pos, data: { kind: "duration", amount: 1, unit: "days" } };
    const g: FlowGraph = { nodes: [trigger, w1, w2], edges: [{ id: "a", source: "t", target: "w1" }, { id: "b", source: "w1", target: "w2" }, { id: "c", source: "w2", target: "w1" }] };
    expect(validateFlow(g, DEFAULT_SETTINGS).some((p) => /loop/.test(p.message))).toBe(true);
  });

  it("flags incomplete branches", () => {
    const br: FlowNode = {
      id: "b",
      type: "branch",
      position: pos,
      data: {
        branches: [
          { id: "one", label: "Empty", rule: { type: "group", op: "and", conditions: [] } },
          { id: "two", label: "", rule: { type: "group", op: "and", conditions: [{ type: "fact", field: "scans_used", operator: "gte" }] } },
        ],
      },
    };
    const g: FlowGraph = {
      nodes: [trigger, br, exitNode, { id: "x2", type: "exit", position: pos, data: {} }, { id: "x3", type: "exit", position: pos, data: {} }],
      edges: [
        { id: "a", source: "t", target: "b" },
        { id: "b1", source: "b", sourceHandle: "one", target: "x" },
        { id: "b2", source: "b", sourceHandle: "two", target: "x2" },
        { id: "b3", source: "b", sourceHandle: "else", target: "x3" },
      ],
    };
    const msgs = validateFlow(g, DEFAULT_SETTINGS).map((p) => p.message);
    expect(msgs).toContain("Empty: add at least one condition.");
    expect(msgs).toContain("Branch 2: give it a label.");
    expect(msgs.some((m) => /Scans used: add a value/.test(m))).toBe(true);
  });

  it("flags unknown templates and bad push fields", () => {
    const g = linear(trigger, email("m", "33333333-3333-4333-8333-333333333333"), { id: "p", type: "send_push", position: pos, data: { title: "", body: "Hi", url: "javascript:x" } }, exitNode);
    const msgs = validateFlow(g, DEFAULT_SETTINGS, { templateIds }).map((p) => p.message);
    expect(msgs).toContain("The email template no longer exists (or is archived).");
    expect(msgs).toContain("Push needs a title.");
    expect(msgs).toContain("Push link must start with / or https://.");
  });

  it("rejects connections into the trigger and double-used outputs", () => {
    const g = linear(trigger, exitNode);
    g.edges.push({ id: "z", source: "t", sourceHandle: "out", target: "t" });
    expect(validateFlow(g, DEFAULT_SETTINGS).some((p) => /into the trigger/.test(p.message))).toBe(true);
  });
});

describe("engine.step", () => {
  const wait = (data: Extract<FlowNode, { type: "wait" }>["data"]): FlowNode => ({ id: "w", type: "wait", position: pos, data });

  it("trigger advances; exit completes", () => {
    const g = linear(trigger, exitNode);
    expect(step(input(g, "t"))).toMatchObject({ kind: "advance", to: "x", outcome: "passed" });
    expect(step(input(g, "x"))).toMatchObject({ kind: "exit", status: "completed" });
  });

  it("duration wait: waits, then advances once due", () => {
    const g = linear(trigger, wait({ kind: "duration", amount: 2, unit: "days" }), exitNode);
    const r = step(input(g, "w"));
    expect(r).toMatchObject({ kind: "wait_until", at: at("2026-12-16T12:00:00Z") });
    expect(step(input(g, "w", { now: at("2026-12-16T12:00:00Z") }))).toMatchObject({ kind: "advance", to: "x", outcome: "waited" });
  });

  it("until_time uses the user's time zone (and DST)", () => {
    const g = linear(trigger, wait({ kind: "until_time", hour: 9, minute: 0 }), exitNode);
    // 15:00 in New York on Dec 14 → next 09:00 local = 14:00Z on Dec 15.
    const r = step(input(g, "w", { timezone: "America/New_York", nodeEnteredAt: at("2026-12-14T20:00:00Z"), now: at("2026-12-14T20:00:00Z") }));
    expect(r).toMatchObject({ kind: "wait_until", at: at("2026-12-15T14:00:00Z") });
    // Before 09:00 local the same day.
    expect(nextLocalTime(at("2026-12-14T05:00:00Z"), "America/New_York", 9, 0)).toEqual(at("2026-12-14T14:00:00Z"));
    // Summer time (EDT, UTC-4).
    expect(nextLocalTime(at("2026-07-01T20:00:00Z"), "America/New_York", 9, 30)).toEqual(at("2026-07-02T13:30:00Z"));
    // Tokyo, no DST.
    expect(nextLocalTime(at("2026-12-14T00:00:00Z"), "Asia/Tokyo", 20, 0)).toEqual(at("2026-12-14T11:00:00Z"));
    // Bad zone falls back to UTC.
    expect(nextLocalTime(at("2026-12-14T00:00:00Z"), "Not/AZone", 9, 0)).toEqual(at("2026-12-14T09:00:00Z"));
  });

  it("until_event: happened vs timeout vs still waiting", () => {
    const w = wait({ kind: "until_event", event: "app_opened", timeout: { amount: 1, unit: "days" } });
    const g: FlowGraph = {
      nodes: [trigger, w, exitNode, { id: "x2", type: "exit", position: pos, data: {} }],
      edges: [{ id: "a", source: "t", target: "w" }, { id: "h", source: "w", sourceHandle: "happened", target: "x" }, { id: "o", source: "w", sourceHandle: "timeout", target: "x2" }],
    };
    expect(step(input(g, "w", { waitEventCount: 1 }))).toMatchObject({ kind: "advance", handle: "happened", to: "x" });
    const waiting = step(input(g, "w", { waitEventCount: 0, now: at("2026-12-14T18:00:00Z") }));
    expect(waiting).toMatchObject({ kind: "wait_until", at: at("2026-12-15T12:00:00Z"), waitingFor: { event: "app_opened" } });
    expect(step(input(g, "w", { waitEventCount: 0, now: at("2026-12-15T12:00:00Z") }))).toMatchObject({ kind: "advance", handle: "timeout", to: "x2" });
  });

  it("branch: first matching branch wins, otherwise else", () => {
    const br: FlowNode = {
      id: "b",
      type: "branch",
      position: pos,
      data: {
        branches: [
          { id: "zero", label: "Zero", rule: { type: "group", op: "and", conditions: [{ type: "fact", field: "scans_used", operator: "eq", value: 0 }] } },
          { id: "low", label: "Under 10", rule: { type: "group", op: "and", conditions: [{ type: "fact", field: "scans_used", operator: "lt", value: 10 }] } },
        ],
      },
    };
    const g: FlowGraph = {
      nodes: [trigger, br, { id: "x0", type: "exit", position: pos, data: {} }, { id: "x1", type: "exit", position: pos, data: {} }, { id: "xe", type: "exit", position: pos, data: {} }],
      edges: [
        { id: "a", source: "t", target: "b" },
        { id: "b0", source: "b", sourceHandle: "zero", target: "x0" },
        { id: "b1", source: "b", sourceHandle: "low", target: "x1" },
        { id: "be", source: "b", sourceHandle: "else", target: "xe" },
      ],
    };
    const ctx = (n: number) => ({ facts: { user_id: "u", scans_used: n }, eventCounts: {} });
    expect(step(input(g, "b", { evalCtx: ctx(0) }))).toMatchObject({ to: "x0", branch: "Zero" }); // matches both; order wins
    expect(step(input(g, "b", { evalCtx: ctx(5) }))).toMatchObject({ to: "x1", branch: "Under 10" });
    expect(step(input(g, "b", { evalCtx: ctx(50) }))).toMatchObject({ to: "xe", handle: "else", branch: "Else" });
  });

  it("goal met exits before anything else; window respected", () => {
    const settings: FlowSettings = { ...DEFAULT_SETTINGS, goal: { event: "trial_converted", window_days: 7 } };
    const g = linear(trigger, email(), exitNode);
    expect(step(input(g, "m", { settings, goalMet: true }))).toMatchObject({ kind: "exit", status: "goal_met" });
    const entered = at("2026-12-01T00:00:00Z");
    expect(goalReached(settings, entered, at("2026-12-05T00:00:00Z"))).toBe(true);
    expect(goalReached(settings, entered, at("2026-12-09T00:00:00Z"))).toBe(false);
    expect(goalReached(settings, entered, at("2026-11-30T00:00:00Z"))).toBe(false);
    expect(goalReached(DEFAULT_SETTINGS, entered, at("2026-12-05T00:00:00Z"))).toBe(false);
  });

  it("disabled users exit", () => {
    const g = linear(trigger, email(), exitNode);
    expect(step(input(g, "m", { userDisabled: true }))).toMatchObject({ kind: "exit", status: "exited", reason: "disabled" });
  });

  it("re-entry: once vs after N days", () => {
    const now = at("2026-12-14T00:00:00Z");
    expect(reentryAllowed({ mode: "once" }, null, now)).toEqual({ allowed: true });
    expect(reentryAllowed({ mode: "once" }, { entered_at: "2026-01-01T00:00:00Z", status: "completed" }, now)).toEqual({ allowed: false, reason: "reentry_blocked" });
    expect(reentryAllowed({ mode: "after_days", days: 30 }, { entered_at: "2026-12-01T00:00:00Z", status: "completed" }, now)).toEqual({ allowed: false, reason: "reentry_blocked" });
    expect(reentryAllowed({ mode: "after_days", days: 30 }, { entered_at: "2026-11-01T00:00:00Z", status: "goal_met" }, now)).toEqual({ allowed: true });
    expect(reentryAllowed({ mode: "after_days", days: 1 }, { entered_at: "2026-01-01T00:00:00Z", status: "active" }, now)).toEqual({ allowed: false, reason: "already_enrolled" });
  });

  it("marketing sends ask the gate; capped → defer, then skip after maxDeferDays", () => {
    const g = linear(trigger, email(), exitNode);
    const base = input(g, "m", { templateCategory: "marketing" });
    expect(step(base)).toMatchObject({ kind: "send", needsGate: true, channel: "email" });
    expect(step({ ...base, gate: { allowed: true } })).toMatchObject({ kind: "send", needsGate: false, templateId: TPL, category: "marketing" });

    const retryAt = at("2026-12-15T12:00:00Z");
    const capped = { allowed: false as const, reason: "capped" as const, retryAt };
    expect(step({ ...base, gate: capped })).toMatchObject({ kind: "defer", reason: "capped", until: retryAt });
    // Still capped 2 days after the first deferral: defer again, but not past the limit.
    const later = step({ ...base, now: at("2026-12-16T12:00:00Z"), deferredSince: at("2026-12-14T12:00:00Z"), gate: { ...capped, retryAt: at("2026-12-20T00:00:00Z") } });
    expect(later).toMatchObject({ kind: "defer", until: at("2026-12-17T12:00:00Z") });
    // Past maxDeferDays (3): skip and move on.
    const skipped = step({ ...base, now: at("2026-12-17T12:00:00Z"), deferredSince: at("2026-12-14T12:00:00Z"), gate: capped });
    expect(skipped).toMatchObject({ kind: "advance", outcome: "skipped", to: "x" });
  });

  it("quiet hours defer until the window opens", () => {
    const g = linear(trigger, email(), exitNode);
    const r = step(input(g, "m", { templateCategory: "marketing", gate: { allowed: false, reason: "quiet_hours", retryAt: at("2026-12-15T14:00:00Z") } }));
    expect(r).toMatchObject({ kind: "defer", reason: "quiet_hours", until: at("2026-12-15T14:00:00Z") });
  });

  it("transactional templates and caps-off flows skip the gate", () => {
    const g = linear(trigger, email("m", TPL_TX), exitNode);
    expect(step(input(g, "m", { templateCategory: "transactional" }))).toMatchObject({ kind: "send", needsGate: false, category: "transactional" });
    expect(step(input(g, "m", { templateCategory: "marketing", settings: { ...DEFAULT_SETTINGS, apply_caps: false } }))).toMatchObject({ kind: "send", needsGate: false });
    expect(step(input(g, "m", { templateCategory: null }))).toMatchObject({ kind: "advance", outcome: "skipped" });
  });

  it("re-running the same step is idempotent", () => {
    const g = linear(trigger, email(), exitNode);
    const i = input(g, "m", { templateCategory: "marketing", gate: { allowed: true } });
    expect(step(i)).toEqual(step(i));
    expect(idempotencyKey("enr", "m", 1)).toBe(idempotencyKey("enr", "m", 1));
    expect(idempotencyKey("enr", "m", 1)).not.toBe(idempotencyKey("enr", "m", 2));
    expect(idempotencyKey("enr", "m", 1, true)).toBe("enr:m-fallback:1");
    // The sender reports a duplicate key on a re-run: treat it as already sent.
    expect(sendStatusOf({ status: "skipped", skipReason: "duplicate" })).toBe("sent");
    expect(sendStatusOf({ status: "skipped", skipReason: "unsubscribed" })).toBe("skipped");
    expect(afterSend(g, "m", "sent", { now: at("2026-12-14T12:00:00Z"), attempt: 1 })).toMatchObject({ kind: "advance", to: "x", outcome: "sent" });
  });

  it("failed sends retry, then move on", () => {
    const g = linear(trigger, email(), exitNode);
    expect(afterSend(g, "m", "failed", { now: at("2026-12-14T12:00:00Z"), attempt: 1 })).toMatchObject({ kind: "wait_until" });
    expect(afterSend(g, "m", "failed", { now: at("2026-12-14T12:00:00Z"), attempt: 3 })).toMatchObject({ kind: "advance", outcome: "failed" });
  });

  it("push fallback: email only if the push wasn't opened", () => {
    const push: FlowNode = { id: "p", type: "send_push", position: pos, data: { title: "Hi", body: "B", url: "/", fallback_email_template_id: TPL, fallback_after_hours: 24 } };
    const g = linear(trigger, push, exitNode);
    const now = at("2026-12-14T12:00:00Z");
    expect(step(input(g, "p", { settings: { ...DEFAULT_SETTINGS, apply_caps: false } }))).toMatchObject({ kind: "send", channel: "push" });
    expect(afterSend(g, "p", "sent", { now, attempt: 1 })).toMatchObject({ kind: "wait_until", at: at("2026-12-15T12:00:00Z") });
    const st = { settings: { ...DEFAULT_SETTINGS, apply_caps: false }, templateCategory: "marketing" as const };
    expect(step(input(g, "p", { ...st, pushState: { sentAt: now, clicked: false }, now: at("2026-12-14T20:00:00Z") }))).toMatchObject({ kind: "wait_until" });
    expect(step(input(g, "p", { ...st, pushState: { sentAt: now, clicked: true }, now: at("2026-12-15T13:00:00Z") }))).toMatchObject({ kind: "advance", outcome: "clicked" });
    expect(step(input(g, "p", { ...st, pushState: { sentAt: now, clicked: false }, now: at("2026-12-15T13:00:00Z") }))).toMatchObject({ kind: "send", channel: "email", fallback: true, templateId: TPL });
    expect(afterSend(g, "p", "sent", { now, attempt: 1, fallback: true })).toMatchObject({ kind: "advance", outcome: "fallback_sent" });
  });
});

describe("triggers", () => {
  it("matches event names and prop filters", () => {
    const t = { kind: "event" as const, event: "scan_completed", filters: [{ prop: "scan_number", operator: "eq" as const, value: 10 }] };
    expect(triggerMatchesEvent(t, { name: "scan_completed", props: { scan_number: 10 } })).toBe(true);
    expect(triggerMatchesEvent(t, { name: "scan_completed", props: { scan_number: "10" } })).toBe(true);
    expect(triggerMatchesEvent(t, { name: "scan_completed", props: { scan_number: 9 } })).toBe(false);
    expect(triggerMatchesEvent(t, { name: "meal_logged", props: { scan_number: 10 } })).toBe(false);
    expect(triggerMatchesEvent({ kind: "event", event: "scan_completed", filters: [{ prop: "scan_number", operator: "gte", value: 5 }] }, { name: "scan_completed", props: { scan_number: 7 } })).toBe(true);
    expect(triggerMatchesEvent({ kind: "subscription", event: "billing_issue" }, { name: "billing_issue" })).toBe(true);
    expect(triggerMatchesEvent({ kind: "trial_limit", which: "reached" }, { name: "trial_limit_reached" })).toBe(true);
    expect(triggerMatchesEvent({ kind: "subscription", event: "renewal_in_days", days: 3 }, { name: "subscription_renewed" })).toBe(false);
  });
});

describe("seed flows", () => {
  const seedTemplates = new Set(SEED_TEMPLATE_KEYS.map((k) => `seed:${k}`));

  it("all seven validate", () => {
    expect(SEED_FLOWS.map((f) => f.seed_key).sort()).toEqual(
      ["flow_billing_issue", "flow_cancel_winback", "flow_trial_nurture", "flow_trial_reached", "flow_trial_warning", "flow_welcome_paid", "flow_winback_inactive"].sort(),
    );
    for (const f of SEED_FLOWS) expect({ flow: f.seed_key, problems: validateFlow(f.graph, f.settings, { templateIds: seedTemplates }) }).toEqual({ flow: f.seed_key, problems: [] });
  });

  it("billing and welcome are transactional (no caps); the rest respect caps", () => {
    const caps = Object.fromEntries(SEED_FLOWS.map((f) => [f.seed_key, f.settings.apply_caps]));
    expect(caps).toMatchObject({ flow_billing_issue: false, flow_welcome_paid: false, flow_trial_nurture: true, flow_winback_inactive: true });
  });

  it("the migration seeds exactly these graphs", () => {
    const sql = readFileSync(path.resolve(__dirname, "../../supabase/migrations/20261214000006_ops_automations.sql"), "utf8");
    const graphs = [...sql.matchAll(/\$graph\$([\s\S]*?)\$graph\$/g)].map((m) => JSON.parse(m[1]));
    const settings = [...sql.matchAll(/\$settings\$([\s\S]*?)\$settings\$/g)].map((m) => JSON.parse(m[1]));
    expect(graphs).toEqual(SEED_FLOWS.map((f) => f.graph));
    expect(settings).toEqual(SEED_FLOWS.map((f) => f.settings));
    expect(sql).toMatch(/'paused'/);
  });
});

describe("dry run walk", () => {
  const nurture = SEED_FLOWS.find((f) => f.seed_key === "flow_trial_nurture")!;
  const templates = Object.fromEntries(SEED_TEMPLATE_KEYS.map((k) => [`seed:${k}`, { name: k, category: "marketing" as const }]));
  const run = (scans: number, extra: Partial<Parameters<typeof walkFlow>[0]> = {}) =>
    walkFlow({
      graph: nurture.graph,
      settings: nurture.settings,
      evalCtx: { facts: { user_id: "u", scans_used: scans }, eventCounts: {} },
      timezone: "UTC",
      now: at("2026-12-14T12:00:00Z"),
      maxDeferDays: 3,
      templates,
      ...extra,
    });

  it("explains each decision for a user with no scans", () => {
    const r = run(0);
    expect(r.wouldEnroll).toBe(true);
    expect(r.nodeIds).toEqual(["trigger", "wait_1d", "check_scans", "email_first_scan", "wait_2d", "still_zero", "push_nudge", "exit_nudge"]);
    expect(r.steps.map((s) => s.kind)).toEqual(["enter", "wait", "branch", "send", "wait", "branch", "send", "exit"]);
    expect(r.steps[2].decision).toMatch(/Matched "No scans yet"/);
    expect(r.steps[3].decision).toMatch(/Would send the email “tpl_first_scan”/);
    expect(r.edgeIds).toHaveLength(7);
    expect(r.notes.some((n) => /trial_converted/.test(n))).toBe(true);
  });

  it("takes the 10+ branch and the else branch", () => {
    expect(run(12).nodeIds).toEqual(["trigger", "wait_1d", "check_scans", "email_on_a_roll", "exit_roll"]);
    expect(run(3).nodeIds).toEqual(["trigger", "wait_1d", "check_scans", "email_tips", "exit_tips"]);
    expect(run(3).steps[2].decision).toMatch(/Else/);
  });

  it("reports caps and blocked entry without sending", () => {
    const r = run(12, { gates: { email: { allowed: false, reason: "capped", retryAt: at("2026-12-16T00:00:00Z") } }, reentry: { allowed: false, reason: "reentry_blocked" } });
    expect(r.wouldEnroll).toBe(false);
    expect(r.steps.some((s) => s.kind === "defer" && /frequency cap/.test(s.decision))).toBe(true);
    expect(r.nodeIds).toContain("exit_roll");
  });
});
