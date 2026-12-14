import { z } from "zod";
import { ruleGroupSchema, type RuleGroup } from "../conditions";

/**
 * The automation flow graph stored in automation_flows.graph (the draft) and
 * automation_flow_versions.graph (immutable published copies). Pure and
 * client-safe: the builder, validator, engine and dry run all share it.
 *
 * Schemas are deliberately lenient about *content* (an email node may have an
 * empty template id while you're still building) — completeness is checked by
 * validate.ts before publishing.
 */

export const NODE_TYPES = ["trigger", "wait", "branch", "send_email", "send_push", "exit"] as const;
export type FlowNodeType = (typeof NODE_TYPES)[number];

export const EVENT_NAME_RE = /^[a-z][a-z0-9_]{1,59}$/;
const eventNameLoose = z.string().max(60);
const idStr = z.string().min(1).max(80);
const pos = z.object({ x: z.number().finite(), y: z.number().finite() });

export const PROP_OPERATORS = ["eq", "neq", "gt", "gte", "lt", "lte"] as const;
export type PropOperator = (typeof PROP_OPERATORS)[number];
export const propFilterSchema = z.object({
  prop: z.string().max(40),
  operator: z.enum(PROP_OPERATORS),
  value: z.union([z.string().max(200), z.number().finite(), z.boolean()]),
});
export type PropFilter = z.infer<typeof propFilterSchema>;

export const INACTIVITY_EVENTS = ["app_opened", "meal_logged", "scan_completed"] as const;
export const SUBSCRIPTION_TRIGGER_EVENTS = ["started", "cancelled", "billing_issue", "expired", "refunded", "renewal_in_days"] as const;
export type SubscriptionTriggerEvent = (typeof SUBSCRIPTION_TRIGGER_EVENTS)[number];

export const triggerDataSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("event"), event: eventNameLoose, filters: z.array(propFilterSchema).max(10).default([]) }),
  z.object({ kind: z.literal("segment_entered"), segment_id: z.string().max(80) }),
  z.object({ kind: z.literal("inactivity"), events: z.array(z.enum(INACTIVITY_EVENTS)).max(3), days: z.number().int().min(1).max(365) }),
  z.object({ kind: z.literal("subscription"), event: z.enum(SUBSCRIPTION_TRIGGER_EVENTS), days: z.number().int().min(1).max(60).optional() }),
  z.object({ kind: z.literal("trial_limit"), which: z.enum(["warning", "reached"]) }),
  z.object({ kind: z.literal("signed_up") }),
  z.object({ kind: z.literal("onboarding_incomplete"), hours: z.number().int().min(1).max(24 * 60) }),
]);
export type TriggerData = z.infer<typeof triggerDataSchema>;
export type TriggerKind = TriggerData["kind"];

export const TIME_UNITS = ["minutes", "hours", "days"] as const;
export type TimeUnit = (typeof TIME_UNITS)[number];
export const durationSchema = z.object({ amount: z.number().int().min(1).max(10_000), unit: z.enum(TIME_UNITS) });
export type Duration = z.infer<typeof durationSchema>;

export const waitDataSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("duration"), amount: z.number().int().min(1).max(10_000), unit: z.enum(TIME_UNITS) }),
  z.object({ kind: z.literal("until_time"), hour: z.number().int().min(0).max(23), minute: z.number().int().min(0).max(59) }),
  z.object({ kind: z.literal("until_event"), event: eventNameLoose, timeout: durationSchema }),
]);
export type WaitData = z.infer<typeof waitDataSchema>;

export const branchItemSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,40}$/),
  label: z.string().max(60),
  rule: ruleGroupSchema,
});
export type BranchItem = { id: string; label: string; rule: RuleGroup };
export const branchDataSchema = z.object({ branches: z.array(branchItemSchema).max(10) });
export type BranchData = { branches: BranchItem[] };

export const emailDataSchema = z.object({ template_id: z.string().max(80) });
export type EmailData = z.infer<typeof emailDataSchema>;

export const pushDataSchema = z.object({
  title: z.string().max(80),
  body: z.string().max(240),
  url: z.string().max(500),
  fallback_email_template_id: z.string().max(80).nullable().optional(),
  fallback_after_hours: z.number().int().min(1).max(168).nullable().optional(),
});
export type PushData = z.infer<typeof pushDataSchema>;

export const exitDataSchema = z.object({}).passthrough();

const base = { id: idStr, position: pos };
export const flowNodeSchema = z.discriminatedUnion("type", [
  z.object({ ...base, type: z.literal("trigger"), data: triggerDataSchema }),
  z.object({ ...base, type: z.literal("wait"), data: waitDataSchema }),
  z.object({ ...base, type: z.literal("branch"), data: branchDataSchema }),
  z.object({ ...base, type: z.literal("send_email"), data: emailDataSchema }),
  z.object({ ...base, type: z.literal("send_push"), data: pushDataSchema }),
  z.object({ ...base, type: z.literal("exit"), data: exitDataSchema }),
]);

export type TriggerNode = { id: string; position: { x: number; y: number }; type: "trigger"; data: TriggerData };
export type WaitNode = { id: string; position: { x: number; y: number }; type: "wait"; data: WaitData };
export type BranchNode = { id: string; position: { x: number; y: number }; type: "branch"; data: BranchData };
export type EmailNode = { id: string; position: { x: number; y: number }; type: "send_email"; data: EmailData };
export type PushNode = { id: string; position: { x: number; y: number }; type: "send_push"; data: PushData };
export type ExitNode = { id: string; position: { x: number; y: number }; type: "exit"; data: Record<string, unknown> };
export type FlowNode = TriggerNode | WaitNode | BranchNode | EmailNode | PushNode | ExitNode;

export const flowEdgeSchema = z.object({
  id: idStr,
  source: idStr,
  sourceHandle: z.string().max(80).nullable().optional(),
  target: idStr,
});
export type FlowEdge = { id: string; source: string; sourceHandle?: string | null; target: string };

export const flowGraphSchema = z.object({
  nodes: z.array(flowNodeSchema).max(200),
  edges: z.array(flowEdgeSchema).max(400),
});
export interface FlowGraph {
  nodes: FlowNode[];
  edges: FlowEdge[];
}

export const EMPTY_GRAPH: FlowGraph = { nodes: [], edges: [] };

/** Parse stored JSON; returns null if it doesn't fit the schema. */
export function parseGraph(raw: unknown): FlowGraph | null {
  const r = flowGraphSchema.safeParse(raw);
  return r.success ? (r.data as FlowGraph) : null;
}

// ---- Handles -----------------------------------------------------------------------

export const DEFAULT_HANDLE = "out";

export interface OutputHandle {
  id: string;
  label: string;
}

/** The source handles a node exposes, in display order. Exit has none. */
export function outputHandles(node: FlowNode): OutputHandle[] {
  switch (node.type) {
    case "exit":
      return [];
    case "wait":
      return node.data.kind === "until_event"
        ? [
            { id: "happened", label: "Happened" },
            { id: "timeout", label: "Timed out" },
          ]
        : [{ id: DEFAULT_HANDLE, label: "" }];
    case "branch":
      return [...node.data.branches.map((b, i) => ({ id: b.id, label: b.label || `Branch ${i + 1}` })), { id: "else", label: "Else" }];
    default:
      return [{ id: DEFAULT_HANDLE, label: "" }];
  }
}

export function hasInput(node: FlowNode): boolean {
  return node.type !== "trigger";
}

export function handleOf(edge: FlowEdge): string {
  return edge.sourceHandle || DEFAULT_HANDLE;
}

/** The node an output handle leads to (null if dangling). */
export function nextNodeId(graph: FlowGraph, nodeId: string, handle: string = DEFAULT_HANDLE): string | null {
  const e = graph.edges.find((x) => x.source === nodeId && handleOf(x) === handle);
  return e ? e.target : null;
}

export function findTrigger(graph: FlowGraph): TriggerNode | null {
  return (graph.nodes.find((n) => n.type === "trigger") as TriggerNode | undefined) ?? null;
}

export function nodeById(graph: FlowGraph, id: string | null | undefined): FlowNode | null {
  if (!id) return null;
  return graph.nodes.find((n) => n.id === id) ?? null;
}

// ---- Helpers ------------------------------------------------------------------------

export function durationMs(d: { amount: number; unit: TimeUnit }): number {
  const unit = d.unit === "minutes" ? 60_000 : d.unit === "hours" ? 3_600_000 : 86_400_000;
  return d.amount * unit;
}

export function fmtDuration(d: { amount: number; unit: TimeUnit }): string {
  const u = d.amount === 1 ? d.unit.replace(/s$/, "") : d.unit;
  return `${d.amount} ${u}`;
}

/** Event name a trigger listens for, if it's event-driven (null = evaluated by the sweep). */
export function triggerEventName(t: TriggerData): string | null {
  switch (t.kind) {
    case "event":
      return t.event || null;
    case "signed_up":
      return "signed_up";
    case "trial_limit":
      return t.which === "warning" ? "trial_limit_warning" : "trial_limit_reached";
    case "subscription":
      return SUBSCRIPTION_EVENT_NAMES[t.event];
    default:
      return null;
  }
}

export const SUBSCRIPTION_EVENT_NAMES: Record<SubscriptionTriggerEvent, string | null> = {
  started: "subscription_started",
  cancelled: "subscription_cancelled",
  billing_issue: "billing_issue",
  expired: "subscription_expired",
  refunded: "refunded",
  renewal_in_days: null,
};

/** Triggers evaluated each cron run in SQL rather than from the event stream. */
export function isSweepTrigger(t: TriggerData): boolean {
  return triggerEventName(t) === null;
}

/** Does an event match a trigger (name + prop filters)? */
export function triggerMatchesEvent(t: TriggerData, ev: { name: string; props?: Record<string, unknown> | null }): boolean {
  const name = triggerEventName(t);
  if (!name || name !== ev.name) return false;
  if (t.kind !== "event") return true;
  return t.filters.every((f) => propMatches(f, ev.props?.[f.prop]));
}

export function propMatches(f: PropFilter, actual: unknown): boolean {
  if (actual === undefined || actual === null) return f.operator === "neq";
  const bothNumeric = isNumeric(actual) && isNumeric(f.value);
  if (f.operator === "eq" || f.operator === "neq") {
    const eq = bothNumeric ? Number(actual) === Number(f.value) : String(actual) === String(f.value);
    return f.operator === "eq" ? eq : !eq;
  }
  if (!bothNumeric) return false;
  const a = Number(actual);
  const b = Number(f.value);
  if (f.operator === "gt") return a > b;
  if (f.operator === "gte") return a >= b;
  if (f.operator === "lt") return a < b;
  return a <= b;
}

function isNumeric(v: unknown): boolean {
  if (typeof v === "number") return Number.isFinite(v);
  if (typeof v === "string" && v.trim() !== "") return Number.isFinite(Number(v));
  return false;
}

/** Short random id for nodes/edges/branches created in the builder. */
export function newId(prefix: string): string {
  const r = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${r}${Date.now().toString(36).slice(-3)}`;
}

/** Template ids referenced by email nodes and push fallbacks. */
export function referencedTemplateIds(graph: FlowGraph): string[] {
  const out = new Set<string>();
  for (const n of graph.nodes) {
    if (n.type === "send_email" && n.data.template_id) out.add(n.data.template_id);
    if (n.type === "send_push" && n.data.fallback_email_template_id) out.add(n.data.fallback_email_template_id);
  }
  return [...out];
}
