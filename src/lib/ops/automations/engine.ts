import { describeRule, evaluateRule, type EvalContext } from "../conditions";
import { DEFAULT_HANDLE, durationMs, fmtDuration, nextNodeId, nodeById, type FlowGraph, type FlowNode, type PushData } from "./graph";
import type { FlowSettings } from "./settings";
import { nextLocalTime } from "./time";

/**
 * The automation engine's pure step function. Given where an enrollment is and
 * everything the runner fetched about the user, decide the next action. No I/O:
 * the runner (runner.ts) performs sends, writes step runs and persists state.
 *
 * Calling step() again with the same input always returns the same action, so
 * a re-run after a crash repeats the same decision; sends are made idempotent
 * by idempotencyKey() and step-run rows by (enrollment, node, attempt).
 */

/** Same shape as messaging's Gate (kept local so this file stays client-safe). */
export type GateAnswer = { allowed: true } | { allowed: false; reason: "capped" | "quiet_hours"; retryAt: Date };

export const MAX_SEND_ATTEMPTS = 3;
export const RETRY_DELAY_MS = 15 * 60_000;
/** Safety net: an enrollment advances at most this many nodes in one pass. */
export const MAX_STEPS_PER_PASS = 25;

export interface EngineInput {
  graph: FlowGraph;
  nodeId: string;
  now: Date;
  /** When the user entered the flow. */
  enteredAt: Date;
  /** When the user arrived at the current node. */
  nodeEnteredAt: Date;
  /** User's IANA time zone (profiles.timezone). */
  timezone: string;
  settings: FlowSettings;
  /** getOpsSettings().frequencyCap.maxDeferDays */
  maxDeferDays: number;
  userDisabled?: boolean;
  /** Goal event happened since entering, inside the goal window. */
  goalMet?: boolean;
  /** For branches. */
  evalCtx?: EvalContext;
  /** For until_event waits: matching events since nodeEnteredAt. */
  waitEventCount?: number;
  /** Category of the email template about to be sent (null = template missing). */
  templateCategory?: "marketing" | "transactional" | null;
  /** For send_push nodes with a fallback, once the push went out. */
  pushState?: { sentAt: Date; clicked: boolean; fallbackDone?: boolean } | null;
  /** Answer from checkMarketingGate for the pending send (undefined = not asked yet). */
  gate?: GateAnswer;
  /** First time this node's send was deferred (cap / quiet hours). */
  deferredSince?: Date | null;
  /** 1-based attempt for this node's send (raised after a provider failure). */
  attempt?: number;
}

export interface PushPayload {
  title: string;
  body: string;
  url: string;
}

export type EngineAction =
  | { kind: "advance"; to: string | null; handle: string; outcome: StepOutcome; branch?: string; explain: string }
  | { kind: "wait_until"; at: Date; waitingFor?: { event: string; since: string } | null; explain: string }
  | {
      kind: "send";
      channel: "email" | "push";
      templateId?: string;
      push?: PushPayload;
      category: "marketing" | "transactional";
      /** True = ask checkMarketingGate and call step() again with `gate`. */
      needsGate: boolean;
      /** The fallback email of a push node. */
      fallback?: boolean;
      explain: string;
    }
  | { kind: "defer"; until: Date; reason: "capped" | "quiet_hours"; explain: string }
  | { kind: "exit"; status: "completed" | "goal_met" | "exited" | "failed"; reason: string; explain: string };

export type StepOutcome = "passed" | "waited" | "happened" | "timeout" | "branch" | "sent" | "skipped" | "failed" | "clicked" | "fallback_sent" | "fallback_skipped";

export function step(input: EngineInput): EngineAction {
  const { graph } = input;
  if (input.userDisabled) return { kind: "exit", status: "exited", reason: "disabled", explain: "The account is disabled." };
  if (input.goalMet && input.settings.goal) {
    return { kind: "exit", status: "goal_met", reason: "goal_met", explain: `Reached the goal (${input.settings.goal.event}).` };
  }
  const node = nodeById(graph, input.nodeId);
  if (!node) return { kind: "exit", status: "failed", reason: "missing_node", explain: "The step this user was on no longer exists in their version." };

  const go = (handle: string, outcome: StepOutcome, explain: string, branch?: string): EngineAction => {
    const to = nextNodeId(graph, node.id, handle);
    if (!to) return { kind: "exit", status: "failed", reason: "dangling", explain: `${explain} — but that path isn't connected.` };
    return { kind: "advance", to, handle, outcome, branch, explain };
  };

  switch (node.type) {
    case "trigger":
      return go(DEFAULT_HANDLE, "passed", "Entered the flow.");
    case "exit":
      return { kind: "exit", status: "completed", reason: "exit", explain: "Reached Exit." };
    case "wait":
      return waitStep(node, input, go);
    case "branch": {
      const ctx = input.evalCtx ?? { facts: { user_id: "" }, eventCounts: {} };
      for (const b of node.data.branches) {
        if (evaluateRule(b.rule, ctx)) return go(b.id, "branch", `Matched "${b.label}" (${describeRule(b.rule)}).`, b.label);
      }
      return go("else", "branch", "No branch matched, so took Else.", "Else");
    }
    case "send_email": {
      if (!node.data.template_id || input.templateCategory === null) return go(DEFAULT_HANDLE, "skipped", "Skipped: the email template is missing.");
      const category = input.templateCategory ?? "marketing";
      return sendOrGate(input, go, { kind: "send", channel: "email", templateId: node.data.template_id, category, needsGate: false, explain: "Send the email." });
    }
    case "send_push":
      return pushStep(node, input, go);
  }
}

type Go = (handle: string, outcome: StepOutcome, explain: string, branch?: string) => EngineAction;

function waitStep(node: Extract<FlowNode, { type: "wait" }>, input: EngineInput, go: Go): EngineAction {
  const d = node.data;
  const { now, nodeEnteredAt } = input;
  if (d.kind === "duration") {
    const at = new Date(nodeEnteredAt.getTime() + durationMs(d));
    if (now.getTime() >= at.getTime()) return go(DEFAULT_HANDLE, "waited", `Waited ${fmtDuration(d)}.`);
    return { kind: "wait_until", at, explain: `Waiting ${fmtDuration(d)}.` };
  }
  if (d.kind === "until_time") {
    const at = nextLocalTime(nodeEnteredAt, input.timezone, d.hour, d.minute);
    const hhmm = `${String(d.hour).padStart(2, "0")}:${String(d.minute).padStart(2, "0")}`;
    if (now.getTime() >= at.getTime()) return go(DEFAULT_HANDLE, "waited", `Waited until ${hhmm} (${input.timezone}).`);
    return { kind: "wait_until", at, explain: `Waiting until ${hhmm} in ${input.timezone}.` };
  }
  // until_event
  if ((input.waitEventCount ?? 0) > 0) return go("happened", "happened", `${d.event} happened.`);
  const timeoutAt = new Date(nodeEnteredAt.getTime() + durationMs(d.timeout));
  if (now.getTime() >= timeoutAt.getTime()) return go("timeout", "timeout", `${d.event} didn't happen within ${fmtDuration(d.timeout)}.`);
  return { kind: "wait_until", at: timeoutAt, waitingFor: { event: d.event, since: nodeEnteredAt.toISOString() }, explain: `Waiting for ${d.event} (up to ${fmtDuration(d.timeout)}).` };
}

function pushStep(node: Extract<FlowNode, { type: "send_push" }>, input: EngineInput, go: Go): EngineAction {
  const d: PushData = node.data;
  const ps = input.pushState;
  if (!ps) {
    return sendOrGate(input, go, { kind: "send", channel: "push", push: { title: d.title, body: d.body, url: d.url }, category: "marketing", needsGate: false, explain: "Send the push." });
  }
  // The push went out and a fallback email is configured.
  const hours = d.fallback_after_hours ?? 24;
  const due = new Date(ps.sentAt.getTime() + hours * 3_600_000);
  if (ps.clicked) return go(DEFAULT_HANDLE, "clicked", "Opened the push, so no fallback email.");
  if (ps.fallbackDone) return go(DEFAULT_HANDLE, "fallback_sent", "Fallback email handled.");
  if (input.now.getTime() < due.getTime()) return { kind: "wait_until", at: due, explain: `Waiting ${hours}h to see if the push is opened.` };
  if (!d.fallback_email_template_id || input.templateCategory === null) return go(DEFAULT_HANDLE, "fallback_skipped", "Push not opened, but the fallback template is missing.");
  return sendOrGate(input, go, {
    kind: "send",
    channel: "email",
    templateId: d.fallback_email_template_id,
    category: input.templateCategory ?? "marketing",
    needsGate: false,
    fallback: true,
    explain: `Push not opened within ${hours}h: send the fallback email.`,
  });
}

/** Apply the marketing gate (frequency caps + quiet hours) to a pending send. */
function sendOrGate(input: EngineInput, go: Go, send: Extract<EngineAction, { kind: "send" }>): EngineAction {
  const gated = input.settings.apply_caps && send.category === "marketing";
  if (!gated) return send;
  if (input.gate === undefined) return { ...send, needsGate: true };
  if (input.gate.allowed) return send;
  const since = input.deferredSince ?? input.now;
  const limit = since.getTime() + input.maxDeferDays * 86_400_000;
  const why = input.gate.reason === "capped" ? "frequency cap" : "quiet hours";
  if (input.now.getTime() >= limit) {
    return go(DEFAULT_HANDLE, send.fallback ? "fallback_skipped" : "skipped", `Skipped: held back by the ${why} for more than ${input.maxDeferDays} days.`);
  }
  // Retry when the gate says, but never later than the defer limit (where it's skipped).
  const soonest = input.now.getTime() + 60_000;
  let at = Math.max(input.gate.retryAt.getTime(), soonest);
  if (at > limit) at = Math.max(limit, soonest);
  const until = new Date(at);
  return { kind: "defer", until, reason: input.gate.reason, explain: `Held back by the ${why}; retrying ${until.toISOString()}.` };
}

/** What to do after a send was attempted. */
export function afterSend(
  graph: FlowGraph,
  nodeId: string,
  sendStatus: "sent" | "skipped" | "failed",
  opts: { now: Date; fallback?: boolean; attempt: number },
): EngineAction {
  const node = nodeById(graph, nodeId);
  const go = (handle: string, outcome: StepOutcome, explain: string): EngineAction => {
    const to = nextNodeId(graph, nodeId, handle);
    if (!to) return { kind: "exit", status: "failed", reason: "dangling", explain };
    return { kind: "advance", to, handle, outcome, explain };
  };
  if (sendStatus === "failed") {
    if (opts.attempt < MAX_SEND_ATTEMPTS) return { kind: "wait_until", at: new Date(opts.now.getTime() + RETRY_DELAY_MS * opts.attempt), explain: `Send failed; retry ${opts.attempt + 1} of ${MAX_SEND_ATTEMPTS} soon.` };
    return go(DEFAULT_HANDLE, "failed", `Send failed ${MAX_SEND_ATTEMPTS} times; moving on.`);
  }
  if (opts.fallback) return go(DEFAULT_HANDLE, sendStatus === "sent" ? "fallback_sent" : "fallback_skipped", sendStatus === "sent" ? "Fallback email sent." : "Fallback email skipped.");
  if (node?.type === "send_push" && sendStatus === "sent" && node.data.fallback_email_template_id) {
    const hours = node.data.fallback_after_hours ?? 24;
    return { kind: "wait_until", at: new Date(opts.now.getTime() + hours * 3_600_000), explain: `Push sent; checking in ${hours}h whether it was opened.` };
  }
  return go(DEFAULT_HANDLE, sendStatus, sendStatus === "sent" ? "Sent." : "Skipped by the sender.");
}

/** Map messaging's SendResult to a step outcome. A duplicate means an earlier pass already sent it. */
export function sendStatusOf(result: { status: "sent" | "skipped" | "failed"; skipReason?: string }): "sent" | "skipped" | "failed" {
  if (result.status === "skipped" && result.skipReason === "duplicate") return "sent";
  return result.status;
}

export function idempotencyKey(enrollmentId: string, nodeId: string, attempt: number, fallback = false): string {
  return `${enrollmentId}:${nodeId}${fallback ? "-fallback" : ""}:${attempt}`;
}

/** Goal reached inside its window? `goalAt` = first goal event at/after entering. */
export function goalReached(settings: FlowSettings, enteredAt: Date, goalAt: Date | null): boolean {
  if (!settings.goal || !goalAt) return false;
  const end = enteredAt.getTime() + settings.goal.window_days * 86_400_000;
  return goalAt.getTime() >= enteredAt.getTime() && goalAt.getTime() <= end;
}
