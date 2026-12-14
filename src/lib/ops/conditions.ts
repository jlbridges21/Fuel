import { z } from "zod";

/**
 * The one condition grammar shared by saved segments (compiled to SQL in
 * public.ops_rule_sql) and automation if/else branches (evaluated here, in
 * TypeScript, against one user's fresh facts). Pure: safe for client code.
 */

export type FieldType = "text" | "number" | "bool" | "time";

export interface FactField {
  label: string;
  type: FieldType;
  /** Suggested values for enum-like text fields. */
  options?: string[];
}

/** Whitelisted user_facts columns. Must match public.ops_fact_type(). */
export const FACT_FIELDS = {
  plan: { label: "Plan", type: "text", options: ["trial", "monthly", "annual", "comp"] },
  subscription_status: {
    label: "Subscription status",
    type: "text",
    options: ["trialing", "active", "in_grace", "billing_issue", "cancelled_pending", "expired", "refunded", "paused"],
  },
  billing_period: { label: "Billing period", type: "text", options: ["monthly", "annual"] },
  store: { label: "Store", type: "text", options: ["app_store", "play_store", "stripe", "promotional"] },
  subscription_product: { label: "Product id", type: "text" },
  scans_used: { label: "Scans used", type: "number" },
  scans_remaining: { label: "Scans remaining (trial)", type: "number" },
  trial_scan_limit: { label: "Trial scan limit", type: "number" },
  days_since_signup: { label: "Days since sign-up", type: "number" },
  days_since_last_active: { label: "Days since last active", type: "number" },
  meals_logged_total: { label: "Meals logged (all time)", type: "number" },
  meals_logged_7d: { label: "Meals logged (7 days)", type: "number" },
  mrr_usd: { label: "MRR (USD)", type: "number" },
  ltv_usd: { label: "Lifetime net revenue (USD)", type: "number" },
  ai_cost_usd_total: { label: "AI cost (USD)", type: "number" },
  onboarding_completed: { label: "Finished onboarding", type: "bool" },
  push_enabled: { label: "Push enabled", type: "bool" },
  email_marketing_opt_in: { label: "Subscribed to marketing email", type: "bool" },
  email_suppressed: { label: "Email suppressed (bounce/spam)", type: "bool" },
  created_at: { label: "Signed up at", type: "time" },
  last_active_at: { label: "Last active at", type: "time" },
  first_paid_at: { label: "First paid at", type: "time" },
  cancelled_at: { label: "Cancelled at", type: "time" },
  attribution_source: { label: "Acquisition source", type: "text" },
  attribution_medium: { label: "Acquisition medium", type: "text" },
  attribution_campaign: { label: "Campaign", type: "text" },
  landing_page: { label: "Landing page", type: "text" },
  timezone: { label: "Time zone", type: "text" },
  email: { label: "Email", type: "text" },
  display_name: { label: "Name", type: "text" },
  role: { label: "Role", type: "text", options: ["user", "staff", "super_admin"] },
  status: { label: "Account status", type: "text", options: ["active", "disabled"] },
} as const satisfies Record<string, FactField>;

export type FactFieldName = keyof typeof FACT_FIELDS;
export const FACT_FIELD_NAMES = Object.keys(FACT_FIELDS) as FactFieldName[];

export const FACT_OPERATORS = ["eq", "neq", "gt", "gte", "lt", "lte", "between", "in", "not_in", "is_set", "is_not_set", "contains"] as const;
export type FactOperator = (typeof FACT_OPERATORS)[number];
export const OPERATOR_LABEL: Record<FactOperator, string> = {
  eq: "=",
  neq: "≠",
  gt: ">",
  gte: "≥",
  lt: "<",
  lte: "≤",
  between: "between",
  in: "is one of",
  not_in: "is not one of",
  is_set: "is set",
  is_not_set: "is not set",
  contains: "contains",
};
export function operatorsFor(type: FieldType): FactOperator[] {
  switch (type) {
    case "number":
    case "time":
      return ["eq", "neq", "gt", "gte", "lt", "lte", "between", "is_set", "is_not_set"];
    case "bool":
      return ["eq", "neq"];
    default:
      return ["eq", "neq", "in", "not_in", "contains", "is_set", "is_not_set"];
  }
}

export const EVENT_OPERATORS = ["did", "did_not", "count_gte", "count_lte"] as const;
export type EventOperator = (typeof EVENT_OPERATORS)[number];

const scalar = z.union([z.string().max(500), z.number().finite(), z.boolean()]);
const eventName = z.string().regex(/^[a-z][a-z0-9_]{1,59}$/);

export const factConditionSchema = z.object({
  type: z.literal("fact"),
  field: z.enum(FACT_FIELD_NAMES as [FactFieldName, ...FactFieldName[]]),
  operator: z.enum(FACT_OPERATORS),
  value: z.union([scalar, z.array(scalar).max(100)]).optional(),
});

export const eventConditionSchema = z.object({
  type: z.literal("event"),
  event: eventName,
  operator: z.enum(EVENT_OPERATORS),
  /** Look back this many days; omitted = all time. */
  within_days: z.number().int().min(1).max(3650).optional(),
  count: z.number().int().min(0).max(100000).optional(),
});

export const segmentConditionSchema = z.object({
  type: z.literal("segment"),
  segment_id: z.string().uuid(),
  negate: z.boolean().optional(),
});

/** Automation-only: did the user open/click the previous message sent by this flow? */
export const messageConditionSchema = z.object({
  type: z.literal("message"),
  check: z.enum(["opened_previous", "clicked_previous", "not_opened_previous", "not_clicked_previous"]),
});

/** Automation-only: did an event happen since the user entered this flow? */
export const enrollmentEventConditionSchema = z.object({
  type: z.literal("enrollment_event"),
  event: eventName,
  operator: z.enum(["did", "did_not"]),
});

export type FactCondition = z.infer<typeof factConditionSchema>;
export type EventCondition = z.infer<typeof eventConditionSchema>;
export type SegmentCondition = z.infer<typeof segmentConditionSchema>;
export type MessageCondition = z.infer<typeof messageConditionSchema>;
export type EnrollmentEventCondition = z.infer<typeof enrollmentEventConditionSchema>;
export type Condition = FactCondition | EventCondition | SegmentCondition | MessageCondition | EnrollmentEventCondition;
export interface RuleGroup {
  type: "group";
  op: "and" | "or";
  conditions: Array<Condition | RuleGroup>;
}
export type Rule = Condition | RuleGroup;

export const ruleGroupSchema: z.ZodType<RuleGroup> = z.lazy(() =>
  z.object({
    type: z.literal("group"),
    op: z.enum(["and", "or"]),
    conditions: z
      .array(
        z.union([
          factConditionSchema,
          eventConditionSchema,
          segmentConditionSchema,
          messageConditionSchema,
          enrollmentEventConditionSchema,
          ruleGroupSchema,
        ]),
      )
      .max(50),
  }),
);

/** Segments may not use automation-only conditions. */
export function segmentRuleProblems(rule: Rule, depth = 0): string[] {
  if (depth > 6) return ["Rules are nested too deeply."];
  if (rule.type === "group") return rule.conditions.flatMap((c) => segmentRuleProblems(c, depth + 1));
  if (rule.type === "message" || rule.type === "enrollment_event") return ["Message and since-entry conditions only work inside an automation."];
  return conditionProblems(rule);
}

/** Problems with one condition (incomplete values etc.). Empty = valid. */
export function conditionProblems(c: Condition): string[] {
  if (c.type === "fact") {
    const f = FACT_FIELDS[c.field];
    if (!operatorsFor(f.type).includes(c.operator)) return [`"${OPERATOR_LABEL[c.operator]}" doesn't work with ${f.label}.`];
    if (c.operator === "is_set" || c.operator === "is_not_set") return [];
    if (c.operator === "between") {
      if (!Array.isArray(c.value) || c.value.length !== 2) return [`${f.label}: "between" needs two values.`];
      return [];
    }
    if (c.operator === "in" || c.operator === "not_in") {
      if (!Array.isArray(c.value) || !c.value.length) return [`${f.label}: add at least one value.`];
      return [];
    }
    if (c.value === undefined || c.value === "" || Array.isArray(c.value)) return [`${f.label}: add a value.`];
    if (f.type === "number" && !Number.isFinite(Number(c.value))) return [`${f.label}: must be a number.`];
    if (f.type === "time" && Number.isNaN(Date.parse(String(c.value)))) return [`${f.label}: must be a date.`];
    return [];
  }
  if (c.type === "event" && (c.operator === "count_gte" || c.operator === "count_lte") && c.count === undefined) return ["Event count needs a number."];
  return [];
}

export function ruleProblems(rule: Rule, depth = 0): string[] {
  if (depth > 6) return ["Rules are nested too deeply."];
  if (rule.type === "group") {
    if (!rule.conditions.length && depth > 0) return ["A condition group is empty."];
    return rule.conditions.flatMap((c) => ruleProblems(c, depth + 1));
  }
  return conditionProblems(rule);
}

// ---- Evaluation (automations, dry runs) -----------------------------------------------

export type UserFacts = { user_id: string } & Partial<Record<FactFieldName, string | number | boolean | null>>;

/** Everything the evaluator needs beyond the facts row, fetched up front by the caller. */
export interface EvalContext {
  facts: UserFacts;
  /** Count of events by name in the window (key from eventKey). */
  eventCounts: Record<string, number>;
  /** Events since enrollment, by name (automations only). */
  enrollmentEvents?: Record<string, number>;
  /** Segment membership by id (pre-computed). */
  segments?: Record<string, boolean>;
  /** Previous message sent by this flow to this user. */
  previousMessage?: { opened: boolean; clicked: boolean } | null;
  now?: Date;
}

export function eventKey(event: string, withinDays?: number): string {
  return `${event}@${withinDays ?? "all"}`;
}

/** What to fetch before evaluating a rule. */
export function ruleRequirements(rule: Rule): { events: Array<{ event: string; withinDays?: number }>; enrollmentEvents: string[]; segments: string[]; previousMessage: boolean } {
  const out = { events: [] as Array<{ event: string; withinDays?: number }>, enrollmentEvents: [] as string[], segments: [] as string[], previousMessage: false };
  const seen = new Set<string>();
  const walk = (r: Rule) => {
    if (r.type === "group") return r.conditions.forEach(walk);
    if (r.type === "event") {
      const k = eventKey(r.event, r.within_days);
      if (!seen.has(k)) {
        seen.add(k);
        out.events.push({ event: r.event, withinDays: r.within_days });
      }
    } else if (r.type === "enrollment_event") {
      if (!out.enrollmentEvents.includes(r.event)) out.enrollmentEvents.push(r.event);
    } else if (r.type === "segment") {
      if (!out.segments.includes(r.segment_id)) out.segments.push(r.segment_id);
    } else if (r.type === "message") out.previousMessage = true;
  };
  walk(rule);
  return out;
}

function coerce(type: FieldType, v: unknown): number | string | boolean | null {
  if (v === null || v === undefined || v === "") return null;
  switch (type) {
    case "number":
      return Number(v);
    case "bool":
      return v === true || v === "true";
    case "time":
      return Date.parse(String(v));
    default:
      return String(v);
  }
}

function evalFact(c: FactCondition, facts: UserFacts): boolean {
  const f = FACT_FIELDS[c.field];
  const actual = coerce(f.type, facts[c.field]);
  switch (c.operator) {
    case "is_set":
      return actual !== null;
    case "is_not_set":
      return actual === null;
    case "eq":
      return actual !== null && actual === coerce(f.type, c.value);
    case "neq":
      // Matches SQL "is distinct from": null ≠ value is true.
      return actual !== coerce(f.type, c.value);
    case "gt":
    case "gte":
    case "lt":
    case "lte": {
      const want = coerce(f.type, c.value);
      if (actual === null || want === null) return false;
      if (c.operator === "gt") return actual > want;
      if (c.operator === "gte") return actual >= want;
      if (c.operator === "lt") return actual < want;
      return actual <= want;
    }
    case "between": {
      if (!Array.isArray(c.value) || actual === null) return false;
      const lo = coerce(f.type, c.value[0]);
      const hi = coerce(f.type, c.value[1]);
      return lo !== null && hi !== null && actual >= lo && actual <= hi;
    }
    case "in":
    case "not_in": {
      const list = (Array.isArray(c.value) ? c.value : []).map((v) => coerce(f.type, v));
      // SQL: null in (...) is unknown → no match for either operator.
      if (actual === null) return false;
      const hit = list.includes(actual);
      return c.operator === "in" ? hit : !hit;
    }
    case "contains":
      return actual !== null && String(actual).toLowerCase().includes(String(c.value ?? "").toLowerCase());
  }
}

export function evaluateRule(rule: Rule, ctx: EvalContext): boolean {
  switch (rule.type) {
    case "group": {
      if (!rule.conditions.length) return true;
      return rule.op === "or" ? rule.conditions.some((c) => evaluateRule(c, ctx)) : rule.conditions.every((c) => evaluateRule(c, ctx));
    }
    case "fact":
      return evalFact(rule, ctx.facts);
    case "event": {
      const n = ctx.eventCounts[eventKey(rule.event, rule.within_days)] ?? 0;
      if (rule.operator === "did") return n > 0;
      if (rule.operator === "did_not") return n === 0;
      if (rule.operator === "count_gte") return n >= (rule.count ?? 1);
      return n <= (rule.count ?? 1);
    }
    case "enrollment_event": {
      const n = ctx.enrollmentEvents?.[rule.event] ?? 0;
      return rule.operator === "did" ? n > 0 : n === 0;
    }
    case "segment": {
      const hit = ctx.segments?.[rule.segment_id] ?? false;
      return rule.negate ? !hit : hit;
    }
    case "message": {
      const m = ctx.previousMessage;
      if (rule.check === "opened_previous") return Boolean(m?.opened);
      if (rule.check === "clicked_previous") return Boolean(m?.clicked);
      if (rule.check === "not_opened_previous") return !m?.opened;
      return !m?.clicked;
    }
  }
}

/** Human-readable one-liner for a rule (used in the builder and dry runs). */
export function describeRule(rule: Rule, segmentNames: Record<string, string> = {}): string {
  switch (rule.type) {
    case "group":
      if (!rule.conditions.length) return "everyone";
      return rule.conditions.map((c) => (c.type === "group" ? `(${describeRule(c, segmentNames)})` : describeRule(c, segmentNames))).join(rule.op === "or" ? " or " : " and ");
    case "fact": {
      const f = FACT_FIELDS[rule.field];
      if (rule.operator === "is_set" || rule.operator === "is_not_set") return `${f.label} ${OPERATOR_LABEL[rule.operator]}`;
      const v = Array.isArray(rule.value) ? rule.value.join(rule.operator === "between" ? " and " : ", ") : String(rule.value ?? "");
      return `${f.label} ${OPERATOR_LABEL[rule.operator]} ${v}`;
    }
    case "event": {
      const w = rule.within_days ? ` in the last ${rule.within_days} days` : "";
      if (rule.operator === "did") return `did ${rule.event}${w}`;
      if (rule.operator === "did_not") return `did not ${rule.event}${w}`;
      return `${rule.event} count ${rule.operator === "count_gte" ? "≥" : "≤"} ${rule.count ?? 1}${w}`;
    }
    case "enrollment_event":
      return `${rule.operator === "did" ? "did" : "did not"} ${rule.event} since entering`;
    case "segment":
      return `${rule.negate ? "not in" : "in"} segment ${segmentNames[rule.segment_id] ?? rule.segment_id.slice(0, 8)}`;
    case "message":
      return rule.check.replace(/_/g, " ").replace("previous", "the previous message");
  }
}

export const EMPTY_GROUP: RuleGroup = { type: "group", op: "and", conditions: [] };
