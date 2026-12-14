/**
 * Pure helpers behind <RuleBuilder> (src/components/ops/rule-builder.tsx).
 * Client-safe; unit tested in tests/unit/ops-customers.test.ts.
 */
import {
  conditionProblems,
  FACT_FIELDS,
  operatorsFor,
  segmentRuleProblems,
  ruleProblems,
  type Condition,
  type FactCondition,
  type FactFieldName,
  type FactOperator,
  type FieldType,
  type Rule,
  type RuleGroup,
} from "./conditions";

export type BuilderMode = "segment" | "automation";
export type ConditionKind = Condition["type"];
/** Index path from the root group to a node: [] = root, [2] = third child, [2, 0] = its first child. */
export type RulePath = number[];

/** The root group is depth 1; groups may nest up to this depth. */
export const MAX_GROUP_DEPTH = 3;

export const KIND_LABEL: Record<ConditionKind, string> = {
  fact: "User fact",
  event: "Event",
  segment: "Segment",
  message: "Previous message",
  enrollment_event: "Since entering flow",
};

export function kindsFor(mode: BuilderMode): ConditionKind[] {
  return mode === "automation" ? ["fact", "event", "segment", "message", "enrollment_event"] : ["fact", "event", "segment"];
}

export function emptyGroup(op: "and" | "or" = "and"): RuleGroup {
  return { type: "group", op, conditions: [] };
}

/** Sensible default value for a field + operator (undefined = no value needed). */
export function defaultValue(field: FactFieldName, op: FactOperator): FactCondition["value"] {
  const f = FACT_FIELDS[field] as { type: FieldType; options?: readonly string[] };
  if (op === "is_set" || op === "is_not_set") return undefined;
  if (op === "in" || op === "not_in") return f.options?.length ? [f.options[0]] : [];
  if (op === "between") return f.type === "time" ? ["", ""] : [0, 10];
  switch (f.type) {
    case "number":
      return 0;
    case "bool":
      return true;
    case "time":
      return "";
    default:
      return f.options?.[0] ?? "";
  }
}

export function newCondition(kind: ConditionKind, opts: { segments?: Array<{ id: string }>; defaultEvent?: string } = {}): Condition {
  switch (kind) {
    case "fact":
      return { type: "fact", field: "plan", operator: "eq", value: "trial" };
    case "event":
      return { type: "event", event: opts.defaultEvent ?? "scan_completed", operator: "did" };
    case "segment":
      return { type: "segment", segment_id: opts.segments?.[0]?.id ?? "", negate: false };
    case "message":
      return { type: "message", check: "opened_previous" };
    case "enrollment_event":
      return { type: "enrollment_event", event: opts.defaultEvent ?? "scan_completed", operator: "did" };
  }
}

/** Switch a fact condition to another field, keeping the operator when it still applies. */
export function changeField(c: FactCondition, field: FactFieldName): FactCondition {
  const ops = operatorsFor(FACT_FIELDS[field].type);
  const operator = ops.includes(c.operator) ? c.operator : ops[0];
  return { type: "fact", field, operator, value: defaultValue(field, operator) };
}

/** Switch operator, reshaping the value (scalar ↔ list ↔ pair ↔ none). */
export function changeOperator(c: FactCondition, operator: FactOperator): FactCondition {
  const prev = c.value;
  const wasList = Array.isArray(prev);
  const wantsList = operator === "in" || operator === "not_in";
  const wantsPair = operator === "between";
  let value: FactCondition["value"];
  if (operator === "is_set" || operator === "is_not_set") value = undefined;
  else if (wantsPair) value = wasList && prev.length === 2 && (c.operator === "between") ? prev : defaultValue(c.field, operator);
  else if (wantsList) value = wasList && c.operator !== "between" ? prev : prev !== undefined && prev !== "" && !wasList ? [prev] : defaultValue(c.field, operator);
  else value = !wasList && prev !== undefined ? prev : defaultValue(c.field, operator);
  return { ...c, operator, value };
}

/** Turn the raw string from an input into the typed value for a field. */
export function parseInput(type: FieldType, raw: string): string | number | boolean {
  if (type === "number") {
    const n = Number(raw);
    return raw.trim() === "" || !Number.isFinite(n) ? "" : n;
  }
  if (type === "bool") return raw === "true";
  return raw;
}

/** "a, b , c" → ["a","b","c"] (typed for number fields). */
export function parseList(type: FieldType, raw: string): Array<string | number> {
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => (type === "number" && Number.isFinite(Number(s)) ? Number(s) : s));
}

export function getAt(root: RuleGroup, path: RulePath): Rule {
  let node: Rule = root;
  for (const i of path) {
    if (node.type !== "group") throw new Error("Invalid rule path");
    node = node.conditions[i];
  }
  return node;
}

/** Immutable replace of the node at `path`. */
export function updateAt(root: RuleGroup, path: RulePath, fn: (r: Rule) => Rule): RuleGroup {
  if (!path.length) {
    const next = fn(root);
    if (next.type !== "group") throw new Error("The root must stay a group");
    return next;
  }
  const [i, ...rest] = path;
  return {
    ...root,
    conditions: root.conditions.map((c, j) => (j !== i ? c : rest.length ? updateAt(c as RuleGroup, rest, fn) : fn(c))),
  };
}

export function removeAt(root: RuleGroup, path: RulePath): RuleGroup {
  if (!path.length) return emptyGroup(root.op);
  const parent = path.slice(0, -1);
  const idx = path[path.length - 1];
  return updateAt(root, parent, (g) => ({ ...(g as RuleGroup), conditions: (g as RuleGroup).conditions.filter((_, j) => j !== idx) }));
}

export function appendAt(root: RuleGroup, groupPath: RulePath, item: Rule): RuleGroup {
  return updateAt(root, groupPath, (g) => ({ ...(g as RuleGroup), conditions: [...(g as RuleGroup).conditions, item] }));
}

/** Depth of the deepest group (root alone = 1). */
export function groupDepth(g: RuleGroup): number {
  const kids = g.conditions.filter((c): c is RuleGroup => c.type === "group");
  return 1 + (kids.length ? Math.max(...kids.map(groupDepth)) : 0);
}

/** Every problem with the rules as built, in the given mode (empty = ready to save). */
export function builderProblems(g: RuleGroup, mode: BuilderMode): string[] {
  const out = mode === "segment" ? segmentRuleProblems(g) : ruleProblems(g);
  if (groupDepth(g) > MAX_GROUP_DEPTH) out.push(`Groups can be nested at most ${MAX_GROUP_DEPTH} deep.`);
  const walk = (r: Rule, depth: number) => {
    if (r.type === "group") {
      if (!r.conditions.length && depth > 0 && mode === "segment") {
        // ruleProblems already reports empty nested groups in automation mode
        out.push("A condition group is empty.");
      }
      r.conditions.forEach((c) => walk(c, depth + 1));
    } else if (r.type === "segment" && !r.segment_id) out.push("Pick a segment.");
    else if ((r.type === "event" || r.type === "enrollment_event") && !r.event) out.push("Pick an event.");
  };
  walk(g, 0);
  return [...new Set(out)];
}

/** Problems for one condition row (shown inline under it). */
export function rowProblems(c: Condition, mode: BuilderMode): string[] {
  if (mode === "segment" && (c.type === "message" || c.type === "enrollment_event")) return ["Only works inside an automation."];
  if (c.type === "segment" && !c.segment_id) return ["Pick a segment."];
  return conditionProblems(c);
}
