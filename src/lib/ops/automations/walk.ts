import type { EvalContext } from "../conditions";
import { describeNode, NODE_TITLES } from "./describe";
import { step, type GateAnswer } from "./engine";
import { findTrigger, handleOf, nodeById, type FlowGraph } from "./graph";
import type { FlowSettings } from "./settings";

/**
 * Dry run core (pure): walk a flow for one user using the real engine step
 * function, pretending time passes at each wait. Nothing is sent.
 */

export interface DryRunStep {
  nodeId: string;
  type: string;
  title: string;
  summary: string;
  decision: string;
  handle?: string;
  kind: "enter" | "wait" | "branch" | "send" | "skip" | "defer" | "exit" | "stop";
}

export interface DryRunResult {
  wouldEnroll: boolean;
  notes: string[];
  steps: DryRunStep[];
  nodeIds: string[];
  edgeIds: string[];
}

export interface WalkInput {
  graph: FlowGraph;
  settings: FlowSettings;
  evalCtx: EvalContext;
  timezone: string;
  now: Date;
  maxDeferDays: number;
  /** Template names + categories by id. */
  templates: Record<string, { name: string; category: "marketing" | "transactional" }>;
  segmentNames?: Record<string, string>;
  audience?: { matches: boolean; name?: string } | null;
  reentry?: { allowed: boolean; reason?: string } | null;
  disabled?: boolean;
  /** Current marketing gate answers for this user (omit = assume allowed). */
  gates?: { email?: GateAnswer; push?: GateAnswer };
}

export function walkFlow(input: WalkInput): DryRunResult {
  const { graph, settings } = input;
  const notes: string[] = [];
  const steps: DryRunStep[] = [];
  const nodeIds: string[] = [];
  const edgeIds: string[] = [];
  let wouldEnroll = true;

  if (input.disabled) {
    notes.push("This account is disabled, so it would never be enrolled.");
    wouldEnroll = false;
  }
  if (input.audience && !input.audience.matches) {
    notes.push(`Not in the audience segment${input.audience.name ? ` “${input.audience.name}”` : ""}, so a trigger wouldn't enroll them.`);
    wouldEnroll = false;
  }
  if (input.reentry && !input.reentry.allowed) {
    notes.push(input.reentry.reason === "already_enrolled" ? "They're already in this flow right now." : "The re-entry policy blocks them from entering again.");
    wouldEnroll = false;
  }
  if (settings.goal) notes.push(`Goal: ${settings.goal.event} within ${settings.goal.window_days} days — reaching it at any point exits them as converted.`);
  notes.push("Branches use their facts as of right now; waits are skipped over as if time passed.");

  const trigger = findTrigger(graph);
  if (!trigger) return { wouldEnroll: false, notes: [...notes, "The flow has no trigger."], steps, nodeIds, edgeIds };

  const names = { templates: Object.fromEntries(Object.entries(input.templates).map(([k, v]) => [k, v.name])), segments: input.segmentNames };
  let t = input.now;
  let current: string | null = trigger.id;
  const seen = new Set<string>();

  while (current && steps.length < 60) {
    const node = nodeById(graph, current);
    if (!node) break;
    if (seen.has(node.id)) {
      steps.push({ nodeId: node.id, type: node.type, title: NODE_TITLES[node.type], summary: "", decision: "Loop detected; stopping.", kind: "stop" });
      break;
    }
    seen.add(node.id);
    nodeIds.push(node.id);
    const base = { nodeId: node.id, type: node.type, title: NODE_TITLES[node.type], summary: describeNode(node, names) };
    const tplId = node.type === "send_email" ? node.data.template_id : null;
    const common = {
      graph,
      nodeId: node.id,
      enteredAt: input.now,
      nodeEnteredAt: t,
      timezone: input.timezone,
      settings,
      maxDeferDays: input.maxDeferDays,
      evalCtx: input.evalCtx,
      waitEventCount: 0,
      templateCategory: tplId ? (input.templates[tplId]?.category ?? null) : undefined,
    };

    let action = step({ ...common, now: t });
    let kind: DryRunStep["kind"] = node.type === "trigger" ? "enter" : node.type === "branch" ? "branch" : "send";
    let decision = action.explain;

    if (action.kind === "wait_until") {
      const at = action.at;
      t = at;
      action = step({ ...common, now: at });
      kind = "wait";
      decision = `${decision} Then: ${action.explain}`;
    }
    if (action.kind === "send") {
      const channel = action.channel;
      if (action.needsGate) {
        const gate = input.gates?.[channel] ?? { allowed: true };
        action = step({ ...common, now: t, gate });
        if (action.kind === "defer") {
          steps.push({ ...base, decision: `Right now this would be held back: ${action.explain}`, kind: "defer" });
          action = step({ ...common, now: t, gate: { allowed: true } });
        }
      }
      if (action.kind === "send") {
        const what = action.channel === "email" ? `email “${names.templates[action.templateId ?? ""] ?? "template"}” (${action.category})` : `push “${action.push?.title}”`;
        decision = `Would send the ${what}. Nothing is actually sent in a dry run.`;
        if (node.type === "send_push" && node.data.fallback_email_template_id) {
          decision += ` If it isn't opened within ${node.data.fallback_after_hours ?? 24}h, the fallback email “${names.templates[node.data.fallback_email_template_id] ?? "template"}” goes out.`;
        }
        kind = "send";
        steps.push({ ...base, decision, kind });
        const edge = graph.edges.find((e) => e.source === node.id && handleOf(e) === "out");
        if (edge) edgeIds.push(edge.id);
        current = edge?.target ?? null;
        if (!edge) steps.push({ ...base, decision: "This path isn't connected.", kind: "stop" });
        continue;
      }
    }
    if (action.kind === "advance") {
      if (action.outcome === "skipped") kind = "skip";
      steps.push({ ...base, decision, handle: action.handle, kind });
      const edge = graph.edges.find((e) => e.source === node.id && handleOf(e) === action.handle);
      if (edge) edgeIds.push(edge.id);
      current = action.to;
      continue;
    }
    if (action.kind === "exit") {
      steps.push({ ...base, decision: action.explain, kind: action.status === "completed" ? "exit" : "stop" });
      break;
    }
    steps.push({ ...base, decision, kind: "stop" });
    break;
  }
  return { wouldEnroll, notes, steps, nodeIds, edgeIds };
}
