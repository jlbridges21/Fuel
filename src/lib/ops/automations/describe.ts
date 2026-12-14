import { describeRule } from "../conditions";
import { fmtDuration, type FlowNode, type TriggerData, type WaitData } from "./graph";

/** Human-readable summaries for the builder, the list page and dry runs. Pure. */

export const NODE_TITLES: Record<FlowNode["type"], string> = {
  trigger: "Trigger",
  wait: "Wait",
  branch: "If / else",
  send_email: "Send email",
  send_push: "Send push",
  exit: "Exit",
};

const SUB_LABEL: Record<string, string> = {
  started: "Subscription started",
  cancelled: "Subscription cancelled",
  billing_issue: "Billing issue",
  expired: "Subscription expired",
  refunded: "Refunded",
};

export interface Names {
  templates?: Record<string, string>;
  segments?: Record<string, string>;
}

export function describeTrigger(t: TriggerData, names: Names = {}): string {
  switch (t.kind) {
    case "event": {
      if (!t.event) return "When an event happens (pick one)";
      const f = t.filters.map((x) => `${x.prop} ${({ eq: "=", neq: "≠", gt: ">", gte: "≥", lt: "<", lte: "≤" })[x.operator]} ${x.value}`).join(", ");
      return `When ${t.event}${f ? ` where ${f}` : ""}`;
    }
    case "segment_entered":
      return t.segment_id ? `Enters segment ${names.segments?.[t.segment_id] ?? t.segment_id.slice(0, 8)}` : "Enters a segment (pick one)";
    case "inactivity":
      return `No ${t.events.length ? t.events.join(" / ") : "activity"} for ${t.days} day${t.days === 1 ? "" : "s"}`;
    case "subscription":
      return t.event === "renewal_in_days" ? `Renews in ${t.days ?? "?"} days` : SUB_LABEL[t.event];
    case "trial_limit":
      return t.which === "warning" ? "Trial: 10 scans left" : "Trial: used all scans";
    case "signed_up":
      return "Signs up";
    case "onboarding_incomplete":
      return `Hasn't finished onboarding after ${t.hours}h`;
  }
}

export function describeWait(w: WaitData): string {
  if (w.kind === "duration") return `Wait ${fmtDuration(w)}`;
  if (w.kind === "until_time") return `Wait until ${String(w.hour).padStart(2, "0")}:${String(w.minute).padStart(2, "0")} (their time)`;
  return `Wait for ${w.event || "an event"} (up to ${fmtDuration(w.timeout)})`;
}

export function describeNode(n: FlowNode, names: Names = {}): string {
  switch (n.type) {
    case "trigger":
      return describeTrigger(n.data, names);
    case "wait":
      return describeWait(n.data);
    case "branch":
      return n.data.branches.length ? n.data.branches.map((b) => `${b.label || "Branch"}: ${b.rule.conditions.length ? describeRule(b.rule, names.segments) : "(no conditions)"}`).join(" · ") : "Add a branch";
    case "send_email":
      return n.data.template_id ? (names.templates?.[n.data.template_id] ?? "Email template") : "Pick a template";
    case "send_push":
      return n.data.title ? `“${n.data.title}”${n.data.fallback_email_template_id ? ` · email if not opened in ${n.data.fallback_after_hours ?? 24}h` : ""}` : "Write the push";
    case "exit":
      return "End of the flow";
  }
}
