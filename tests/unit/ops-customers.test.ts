import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { EVENT_CATALOG } from "@/lib/events";
import { ruleGroupSchema, segmentRuleProblems, type FactCondition, type RuleGroup } from "@/lib/ops/conditions";
import { EVENT_NAME_LIST, eventLabel } from "@/lib/ops/event-names";
import {
  appendAt,
  builderProblems,
  changeField,
  changeOperator,
  emptyGroup,
  getAt,
  groupDepth,
  kindsFor,
  newCondition,
  parseInput,
  parseList,
  removeAt,
  rowProblems,
  updateAt,
} from "@/lib/ops/rule-builder-model";
import { canRunAction, extendedTrialLimit, likeTerm, signupBounds, userActionSchema, usersQuerySchema } from "@/lib/ops/user-actions";

describe("event names (client copy) stay in sync with the server catalog", () => {
  it("has exactly the same names, labels and groups", () => {
    const server = Object.entries(EVENT_CATALOG).map(([name, v]) => ({ name, label: v.label, group: v.group }));
    expect([...EVENT_NAME_LIST].sort((a, b) => a.name.localeCompare(b.name))).toEqual(server.sort((a, b) => a.name.localeCompare(b.name)));
  });
  it("labels unknown names readably", () => {
    expect(eventLabel("scan_completed")).toBe("Completed a scan");
    expect(eventLabel("some_new_thing")).toBe("some new thing");
  });
});

describe("rule builder helpers", () => {
  const plan: FactCondition = { type: "fact", field: "plan", operator: "eq", value: "trial" };

  it("changing field keeps a compatible operator and resets the value", () => {
    const c = changeField(plan, "scans_used");
    expect(c).toEqual({ type: "fact", field: "scans_used", operator: "eq", value: 0 });
    const contains = changeField({ ...plan, operator: "contains", value: "x" }, "scans_used");
    expect(contains.operator).toBe("eq");
    expect(changeField(plan, "push_enabled")).toEqual({ type: "fact", field: "push_enabled", operator: "eq", value: true });
  });

  it("changing operator reshapes the value", () => {
    expect(changeOperator(plan, "in").value).toEqual(["trial"]);
    expect(changeOperator(plan, "is_set").value).toBeUndefined();
    const scans: FactCondition = { type: "fact", field: "scans_used", operator: "gte", value: 5 };
    expect(changeOperator(scans, "between").value).toEqual([0, 10]);
    expect(changeOperator(scans, "lt").value).toBe(5);
    expect(changeOperator({ ...scans, operator: "between", value: [1, 2] }, "gt").value).toBe(0);
  });

  it("parses typed inputs and lists", () => {
    expect(parseInput("number", "12")).toBe(12);
    expect(parseInput("number", "")).toBe("");
    expect(parseInput("bool", "false")).toBe(false);
    expect(parseList("number", "1, 2,x,")).toEqual([1, 2, "x"]);
    expect(parseList("text", " google , ,meta")).toEqual(["google", "meta"]);
  });

  it("edits nested groups immutably by path", () => {
    let g: RuleGroup = emptyGroup();
    g = appendAt(g, [], plan);
    g = appendAt(g, [], emptyGroup("or"));
    g = appendAt(g, [1], newCondition("event"));
    expect(groupDepth(g)).toBe(2);
    expect(getAt(g, [1, 0])).toMatchObject({ type: "event", event: "scan_completed", operator: "did" });
    const g2 = updateAt(g, [0], () => ({ ...plan, value: "comp" }));
    expect((g.conditions[0] as FactCondition).value).toBe("trial");
    expect((g2.conditions[0] as FactCondition).value).toBe("comp");
    const g3 = removeAt(g2, [1, 0]);
    expect((g3.conditions[1] as RuleGroup).conditions).toHaveLength(0);
    expect(removeAt(g3, [])).toEqual(emptyGroup("and"));
  });

  it("reports problems inline and overall", () => {
    const g: RuleGroup = { type: "group", op: "and", conditions: [{ type: "fact", field: "scans_used", operator: "between", value: [1] }, emptyGroup()] };
    const p = builderProblems(g, "segment");
    expect(p.some((x) => x.includes("two values"))).toBe(true);
    expect(p).toContain("A condition group is empty.");
    expect(builderProblems({ type: "group", op: "and", conditions: [plan] }, "segment")).toEqual([]);
  });

  it("limits nesting to 3 levels", () => {
    const deep: RuleGroup = { type: "group", op: "and", conditions: [{ type: "group", op: "or", conditions: [{ type: "group", op: "and", conditions: [{ type: "group", op: "or", conditions: [plan] }] }] }] };
    expect(groupDepth(deep)).toBe(4);
    expect(builderProblems(deep, "segment").some((x) => x.includes("nested"))).toBe(true);
  });

  it("automation-only conditions are rejected in segment mode", () => {
    expect(kindsFor("segment")).toEqual(["fact", "event", "segment"]);
    expect(kindsFor("automation")).toContain("message");
    const msg = newCondition("message");
    expect(rowProblems(msg, "segment")).toHaveLength(1);
    expect(rowProblems(msg, "automation")).toHaveLength(0);
    expect(builderProblems({ type: "group", op: "and", conditions: [msg] }, "segment").length).toBeGreaterThan(0);
    expect(builderProblems({ type: "group", op: "and", conditions: [newCondition("segment")] }, "segment")).toContain("Pick a segment.");
  });
});

describe("User 360 action schemas", () => {
  it("accepts valid actions", () => {
    expect(userActionSchema.parse({ action: "extend_trial", scans: 25, reason: "goodwill" })).toMatchObject({ action: "extend_trial", scans: 25 });
    expect(userActionSchema.parse({ action: "delete", confirm: "DELETE" }).action).toBe("delete");
    expect(userActionSchema.parse({ action: "set_role", role: "staff" }).action).toBe("set_role");
  });
  it("rejects bad input", () => {
    for (const bad of [
      { action: "extend_trial", scans: 0 },
      { action: "extend_trial", scans: 10001 },
      { action: "extend_trial", scans: 1.5 },
      { action: "delete", confirm: "delete" },
      { action: "delete" },
      { action: "set_role", role: "super_admin" },
      { action: "enroll", flow_id: "nope" },
      { action: "resend_message" },
      { action: "make_owner" },
      { action: "unsubscribe", reason: "x".repeat(501) },
    ]) {
      expect(userActionSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });
  it("staff can only resend and (un)subscribe", () => {
    expect(canRunAction("staff", "resend_message")).toBe(true);
    expect(canRunAction("staff", "unsubscribe")).toBe(true);
    expect(canRunAction("staff", "resubscribe")).toBe(true);
    for (const a of ["extend_trial", "grant_comp", "revoke_comp", "enroll", "exit_enrollment", "disable", "enable", "delete", "set_role"] as const) {
      expect(canRunAction("staff", a)).toBe(false);
      expect(canRunAction("owner", a)).toBe(true);
    }
  });
  it("caps the trial limit at 10,000", () => {
    expect(extendedTrialLimit(50, 25)).toBe(75);
    expect(extendedTrialLimit(9990, 100)).toBe(10000);
  });
});

describe("users list query", () => {
  it("treats empty filters as absent and caps the page size", () => {
    const q = usersQuerySchema.parse({ q: "  ", plan: "", subscription_status: "", segment: "", from: "", source: "" });
    expect(q).toMatchObject({ q: undefined, plan: undefined, subscription_status: undefined, segment: undefined, from: undefined, source: undefined, sort: "created_at", dir: "desc", page: 1, limit: 50 });
    expect(usersQuerySchema.safeParse({ limit: "201" }).success).toBe(false);
    expect(usersQuerySchema.safeParse({ sort: "password" }).success).toBe(false);
    expect(usersQuerySchema.parse({ subscription_status: "none" }).subscription_status).toBe("none");
  });
  it("makes the end date inclusive", () => {
    expect(signupBounds("2026-12-01", "2026-12-14")).toEqual({ from: "2026-12-01T00:00:00Z", to: "2026-12-15T00:00:00.000Z" });
    expect(signupBounds()).toEqual({ from: null, to: null });
  });
  it("escapes search terms for ilike / or() filters", () => {
    expect(likeTerm("50%_off\\")).toBe("50\\%\\_off\\\\");
    expect(likeTerm("a,b(c)")).toBe("a b c");
  });
});

describe("seeded segments", () => {
  const sql = readFileSync(path.resolve(__dirname, "../../supabase/migrations/20261214000001_admin_platform.sql"), "utf8");
  const seeds = [...sql.matchAll(/'(\{"type":"group".*?\})',\s*\n\s*'([a-z0-9_]+)'\)/g)].map((m) => ({ rules: JSON.parse(m[1]), key: m[2] }));
  it("seeds all eight starter segments", () => {
    expect(seeds.map((s) => s.key).sort()).toEqual(["billing_issue", "churned_30d", "inactive_7d", "paying_annual", "paying_monthly", "trial_10_plus", "trial_hit_limit", "trial_zero_scans"]);
  });
  it("uses only valid segment rules", () => {
    for (const s of seeds) {
      const parsed = ruleGroupSchema.safeParse(s.rules);
      expect(parsed.success, s.key).toBe(true);
      expect(segmentRuleProblems(parsed.data!), s.key).toEqual([]);
      expect(builderProblems(parsed.data!, "segment"), s.key).toEqual([]);
    }
  });
});
