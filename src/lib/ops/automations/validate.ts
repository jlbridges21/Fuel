import { ruleProblems } from "../conditions";
import { EVENT_NAME_RE, flowGraphSchema, handleOf, hasInput, outputHandles, type FlowGraph, type FlowNode } from "./graph";
import { flowSettingsSchema, type FlowSettings } from "./settings";

/**
 * Pure validation run before publishing (and by the builder's Validate button).
 * Returns every problem found, each pinned to a node where possible.
 */
export interface FlowProblem {
  nodeId: string | null;
  message: string;
}

export interface ValidateOptions {
  /** Ids of existing, non-archived email templates. Omit to skip the existence check. */
  templateIds?: Set<string>;
  /** Ids of saved segments. Omit to skip the existence check. */
  segmentIds?: Set<string>;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function validateFlow(rawGraph: unknown, rawSettings: unknown, opts: ValidateOptions = {}): FlowProblem[] {
  const parsed = flowGraphSchema.safeParse(rawGraph);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return [{ nodeId: null, message: `The flow couldn't be read (${issue?.path.join(".") || "graph"}: ${issue?.message ?? "invalid"}).` }];
  }
  const graph = parsed.data as FlowGraph;
  const problems: FlowProblem[] = [];
  const add = (nodeId: string | null, message: string) => problems.push({ nodeId, message });

  // Ids are unique.
  const byId = new Map<string, FlowNode>();
  for (const n of graph.nodes) {
    if (byId.has(n.id)) add(n.id, "Two steps share the same id.");
    byId.set(n.id, n);
  }

  // Exactly one trigger.
  const triggers = graph.nodes.filter((n) => n.type === "trigger");
  if (triggers.length === 0) add(null, "Add a trigger: every flow starts with exactly one.");
  triggers.slice(1).forEach((t) => add(t.id, "A flow can only have one trigger. Remove this one."));

  // Edges: valid endpoints and handles; one edge per output handle.
  const used = new Set<string>();
  const incoming = new Map<string, number>();
  const out = new Map<string, string[]>();
  for (const e of graph.edges) {
    const src = byId.get(e.source);
    const dst = byId.get(e.target);
    if (!src || !dst) {
      add(src ? src.id : dst ? dst.id : null, "A connection points to a step that no longer exists.");
      continue;
    }
    const handle = handleOf(e);
    if (!outputHandles(src).some((h) => h.id === handle)) {
      add(src.id, src.type === "exit" ? "Exit ends the flow: it can't connect onward." : "A connection leaves from an output this step doesn't have.");
      continue;
    }
    if (!hasInput(dst)) {
      add(dst.id, "Nothing can connect into the trigger.");
      continue;
    }
    if (e.source === e.target) {
      add(src.id, "A step can't connect to itself.");
      continue;
    }
    const key = `${e.source}::${handle}`;
    if (used.has(key)) {
      add(src.id, "One output connects to two steps. Use an If/else to split the path.");
      continue;
    }
    used.add(key);
    incoming.set(e.target, (incoming.get(e.target) ?? 0) + 1);
    out.set(e.source, [...(out.get(e.source) ?? []), e.target]);
  }

  // Every output handle connected → every path ends in Exit.
  for (const n of graph.nodes) {
    for (const h of outputHandles(n)) {
      if (!used.has(`${n.id}::${h.id}`)) {
        add(n.id, h.label ? `The "${h.label}" path isn't connected. Every path must end in Exit.` : "This step isn't connected to a next step. Every path must end in Exit.");
      }
    }
  }

  // Orphans: everything reachable from the trigger.
  const trigger = triggers[0];
  if (trigger) {
    const seen = new Set<string>([trigger.id]);
    const stack = [trigger.id];
    while (stack.length) {
      const id = stack.pop()!;
      for (const t of out.get(id) ?? []) {
        if (seen.has(t)) continue;
        seen.add(t);
        stack.push(t);
      }
    }
    for (const n of graph.nodes) if (!seen.has(n.id) && n.type !== "trigger") add(n.id, "This step can't be reached from the trigger.");
  }

  // Cycles (DFS colouring).
  const colour = new Map<string, 0 | 1 | 2>();
  const cyclic = new Set<string>();
  const visit = (id: string) => {
    colour.set(id, 1);
    for (const t of out.get(id) ?? []) {
      const c = colour.get(t) ?? 0;
      if (c === 1) cyclic.add(t);
      else if (c === 0) visit(t);
    }
    colour.set(id, 2);
  };
  for (const n of graph.nodes) if (!colour.get(n.id)) visit(n.id);
  for (const id of cyclic) add(id, "This step is part of a loop. Flows must move forward to an Exit.");

  // Per-node completeness.
  for (const n of graph.nodes) nodeProblems(n, opts).forEach((m) => add(n.id, m));

  // Settings.
  settingsProblems(rawSettings, opts).forEach((m) => add(null, m));

  return problems;
}

export function nodeProblems(n: FlowNode, opts: ValidateOptions = {}): string[] {
  const p: string[] = [];
  switch (n.type) {
    case "trigger": {
      const t = n.data;
      if (t.kind === "event") {
        if (!EVENT_NAME_RE.test(t.event)) p.push("Pick the event that starts this flow.");
        t.filters.forEach((f, i) => {
          if (!/^[a-z][a-z0-9_]{0,39}$/.test(f.prop)) p.push(`Filter ${i + 1}: enter a property name.`);
          if (f.value === "") p.push(`Filter ${i + 1}: enter a value.`);
        });
      } else if (t.kind === "segment_entered") {
        if (!UUID_RE.test(t.segment_id)) p.push("Pick a segment.");
        else if (opts.segmentIds && !opts.segmentIds.has(t.segment_id)) p.push("The segment this trigger uses no longer exists.");
      } else if (t.kind === "inactivity") {
        if (!t.events.length) p.push("Pick at least one activity to watch.");
      } else if (t.kind === "subscription" && t.event === "renewal_in_days" && !t.days) {
        p.push("Enter how many days before renewal.");
      }
      break;
    }
    case "wait": {
      if (n.data.kind === "until_event" && !EVENT_NAME_RE.test(n.data.event)) p.push("Pick the event to wait for.");
      break;
    }
    case "branch": {
      if (!n.data.branches.length) p.push("Add at least one branch (the Else path is automatic).");
      const ids = new Set<string>();
      n.data.branches.forEach((b, i) => {
        const name = b.label || `Branch ${i + 1}`;
        if (ids.has(b.id) || b.id === "else") p.push(`${name}: duplicate branch id.`);
        ids.add(b.id);
        if (!b.label.trim()) p.push(`Branch ${i + 1}: give it a label.`);
        if (!b.rule.conditions.length) p.push(`${name}: add at least one condition.`);
        for (const m of ruleProblems(b.rule)) p.push(`${name}: ${m}`);
        if (opts.segmentIds) for (const s of segmentRefs(b.rule)) if (!opts.segmentIds.has(s)) p.push(`${name}: a segment it uses no longer exists.`);
      });
      break;
    }
    case "send_email": {
      if (!n.data.template_id) p.push("Pick an email template.");
      else if (opts.templateIds && !opts.templateIds.has(n.data.template_id)) p.push("The email template no longer exists (or is archived).");
      break;
    }
    case "send_push": {
      const d = n.data;
      if (!d.title.trim()) p.push("Push needs a title.");
      if (!d.body.trim()) p.push("Push needs a message.");
      if (!d.url.trim()) p.push("Push needs a link (e.g. /).");
      else if (!/^\/(?!\/)/.test(d.url) && !/^https:\/\//.test(d.url)) p.push("Push link must start with / or https://.");
      if (d.fallback_email_template_id) {
        if (opts.templateIds && !opts.templateIds.has(d.fallback_email_template_id)) p.push("The fallback email template no longer exists.");
        if (!d.fallback_after_hours) p.push("Set how many hours to wait before the fallback email.");
      }
      break;
    }
    case "exit":
      break;
  }
  return p;
}

export function settingsProblems(raw: unknown, opts: ValidateOptions = {}): string[] {
  const r = flowSettingsSchema.safeParse(raw ?? {});
  if (!r.success) return [`Flow settings are invalid (${r.error.issues[0]?.path.join(".")}).`];
  const s = r.data as FlowSettings;
  const p: string[] = [];
  if (s.goal && !EVENT_NAME_RE.test(s.goal.event)) p.push("Goal: pick an event (or turn the goal off).");
  if (s.reentry.mode === "after_days" && !s.reentry.days) p.push("Re-entry: enter after how many days.");
  if (s.audience_segment_id && opts.segmentIds && !opts.segmentIds.has(s.audience_segment_id)) p.push("Audience: the segment no longer exists.");
  return p;
}

function segmentRefs(rule: import("../conditions").Rule): string[] {
  if (rule.type === "group") return rule.conditions.flatMap(segmentRefs);
  return rule.type === "segment" ? [rule.segment_id] : [];
}
