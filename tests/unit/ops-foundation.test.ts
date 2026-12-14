import { describe, expect, it } from "vitest";
import { adminOrigin, isAdminHost, isMarketingHost } from "@/lib/site/hosts";
import {
  describeRule,
  evaluateRule,
  eventKey,
  ruleGroupSchema,
  ruleProblems,
  ruleRequirements,
  segmentRuleProblems,
  type EvalContext,
  type RuleGroup,
} from "@/lib/ops/conditions";
import { fmtPct, fmtUsd, pctChange } from "@/lib/ops/format";
import { resolveOpsRange } from "@/lib/ops/range";
import { DEFAULT_OPS_SETTINGS, opsSettingsSchema } from "@/lib/ops/state";
import { opsRoleOf } from "@/lib/ops/auth";

describe("hosts", () => {
  it("routes admin hosts separately from the app and marketing site", () => {
    expect(isAdminHost("admin.pointandeat.com")).toBe(true);
    expect(isAdminHost("admin.localhost:3000")).toBe(true);
    expect(isAdminHost("app.pointandeat.com")).toBe(false);
    expect(isAdminHost("pointandeat.com")).toBe(false);
    expect(isMarketingHost("admin.pointandeat.com")).toBe(false);
  });
  it("builds the admin origin for local and production hosts", () => {
    expect(adminOrigin("localhost:3100")).toBe("http://admin.localhost:3100");
    expect(adminOrigin("app.pointandeat.com")).toBe("https://admin.pointandeat.com");
    expect(adminOrigin("app.pointandeat.com", "https://ops.example.com/")).toBe("https://ops.example.com");
  });
});

describe("roles", () => {
  it("maps profile roles to admin roles", () => {
    expect(opsRoleOf("super_admin")).toBe("owner");
    expect(opsRoleOf("staff")).toBe("staff");
    expect(opsRoleOf("user")).toBeNull();
    expect(opsRoleOf(undefined)).toBeNull();
  });
});

const ctx = (facts: EvalContext["facts"], extra: Partial<EvalContext> = {}): EvalContext => ({ facts, eventCounts: {}, ...extra });

describe("condition grammar", () => {
  const trialZero: RuleGroup = {
    type: "group",
    op: "and",
    conditions: [
      { type: "fact", field: "plan", operator: "eq", value: "trial" },
      { type: "fact", field: "scans_used", operator: "eq", value: 0 },
      { type: "fact", field: "days_since_signup", operator: "gte", value: 2 },
    ],
  };

  it("validates with zod and rejects unknown fields", () => {
    expect(ruleGroupSchema.safeParse(trialZero).success).toBe(true);
    expect(ruleGroupSchema.safeParse({ type: "group", op: "and", conditions: [{ type: "fact", field: "password", operator: "eq", value: 1 }] }).success).toBe(false);
  });

  it("evaluates AND groups against facts", () => {
    expect(evaluateRule(trialZero, ctx({ user_id: "u", plan: "trial", scans_used: 0, days_since_signup: 3 }))).toBe(true);
    expect(evaluateRule(trialZero, ctx({ user_id: "u", plan: "trial", scans_used: 4, days_since_signup: 3 }))).toBe(false);
    expect(evaluateRule(trialZero, ctx({ user_id: "u", plan: "annual", scans_used: 0, days_since_signup: 3 }))).toBe(false);
  });

  it("evaluates OR groups, between, in, is_set and contains", () => {
    const r: RuleGroup = {
      type: "group",
      op: "or",
      conditions: [
        { type: "fact", field: "scans_used", operator: "between", value: [10, 20] },
        { type: "fact", field: "subscription_status", operator: "in", value: ["billing_issue", "in_grace"] },
      ],
    };
    expect(evaluateRule(r, ctx({ user_id: "u", scans_used: 15 }))).toBe(true);
    expect(evaluateRule(r, ctx({ user_id: "u", scans_used: 3, subscription_status: "in_grace" }))).toBe(true);
    expect(evaluateRule(r, ctx({ user_id: "u", scans_used: 3, subscription_status: null }))).toBe(false);
    expect(evaluateRule({ type: "fact", field: "cancelled_at", operator: "is_set" }, ctx({ user_id: "u", cancelled_at: null }))).toBe(false);
    expect(evaluateRule({ type: "fact", field: "email", operator: "contains", value: "GMAIL" }, ctx({ user_id: "u", email: "a@gmail.com" }))).toBe(true);
  });

  it("matches SQL null semantics for neq and not_in", () => {
    expect(evaluateRule({ type: "fact", field: "subscription_status", operator: "neq", value: "active" }, ctx({ user_id: "u", subscription_status: null }))).toBe(true);
    expect(evaluateRule({ type: "fact", field: "subscription_status", operator: "not_in", value: ["active"] }, ctx({ user_id: "u", subscription_status: null }))).toBe(false);
  });

  it("compares timestamps", () => {
    const r = { type: "fact" as const, field: "created_at" as const, operator: "lt" as const, value: "2026-12-01T00:00:00Z" };
    expect(evaluateRule(r, ctx({ user_id: "u", created_at: "2026-11-20T00:00:00Z" }))).toBe(true);
    expect(evaluateRule(r, ctx({ user_id: "u", created_at: "2026-12-02T00:00:00Z" }))).toBe(false);
  });

  it("evaluates event, enrollment-event, segment and message conditions from prefetched data", () => {
    const r: RuleGroup = {
      type: "group",
      op: "and",
      conditions: [
        { type: "event", event: "app_opened", operator: "did_not", within_days: 3 },
        { type: "event", event: "scan_completed", operator: "count_gte", count: 5 },
        { type: "enrollment_event", event: "trial_converted", operator: "did_not" },
        { type: "segment", segment_id: "00000000-0000-0000-0000-000000000001" },
        { type: "message", check: "not_opened_previous" },
      ],
    };
    const req = ruleRequirements(r);
    expect(req.events).toEqual([{ event: "app_opened", withinDays: 3 }, { event: "scan_completed", withinDays: undefined }]);
    expect(req.enrollmentEvents).toEqual(["trial_converted"]);
    expect(req.segments).toEqual(["00000000-0000-0000-0000-000000000001"]);
    expect(req.previousMessage).toBe(true);
    const base = {
      eventCounts: { [eventKey("app_opened", 3)]: 0, [eventKey("scan_completed")]: 6 },
      enrollmentEvents: {},
      segments: { "00000000-0000-0000-0000-000000000001": true },
      previousMessage: { opened: false, clicked: false },
    };
    expect(evaluateRule(r, { facts: { user_id: "u" }, ...base })).toBe(true);
    expect(evaluateRule(r, { facts: { user_id: "u" }, ...base, previousMessage: { opened: true, clicked: false } })).toBe(false);
    expect(evaluateRule(r, { facts: { user_id: "u" }, ...base, eventCounts: { ...base.eventCounts, [eventKey("app_opened", 3)]: 2 } })).toBe(false);
  });

  it("reports incomplete conditions and automation-only conditions in segments", () => {
    expect(ruleProblems({ type: "group", op: "and", conditions: [{ type: "fact", field: "scans_used", operator: "gte" }] })).toHaveLength(1);
    expect(ruleProblems({ type: "group", op: "and", conditions: [{ type: "fact", field: "onboarding_completed", operator: "gt", value: true }] })).toHaveLength(1);
    expect(segmentRuleProblems({ type: "group", op: "and", conditions: [{ type: "message", check: "opened_previous" }] })).toHaveLength(1);
    expect(ruleProblems(trialZero)).toEqual([]);
  });

  it("describes rules in plain words", () => {
    expect(describeRule(trialZero)).toBe("Plan = trial and Scans used = 0 and Days since sign-up ≥ 2");
  });
});

describe("ranges", () => {
  const now = new Date("2026-12-14T15:00:00Z");
  it("gives a same-length previous period", () => {
    const r = resolveOpsRange({ range: "7" }, now);
    expect(r.start).toBe("2026-12-08T00:00:00.000Z");
    expect(r.prevEnd).toBe(r.start);
    expect(new Date(r.start).getTime() - new Date(r.prevStart!).getTime()).toBe(new Date(r.end).getTime() - new Date(r.start).getTime());
  });
  it("compares last month with the month before", () => {
    const r = resolveOpsRange({ range: "prev_month" }, now);
    expect(r.start).toBe("2026-11-01T00:00:00.000Z");
    expect(r.end).toBe("2026-12-01T00:00:00.000Z");
    expect(r.prevStart).toBe("2026-10-01T00:00:00.000Z");
    expect(r.prevEnd).toBe("2026-11-01T00:00:00.000Z");
  });
  it("has no previous period for all time", () => {
    expect(resolveOpsRange({ range: "all" }, now).prevStart).toBeNull();
  });
});

describe("formatting and settings", () => {
  it("formats money, percentages and changes", () => {
    expect(fmtUsd(1234.5)).toBe("$1,235");
    expect(fmtUsd(6.99)).toBe("$6.99");
    expect(fmtPct(0.234)).toBe("23.4%");
    expect(pctChange(120, 100)).toBeCloseTo(0.2);
    expect(pctChange(5, 0)).toBeNull();
  });
  it("ships valid defaults: 3 marketing emails and 1 push per week, 9:00–20:00, 15% store fees", () => {
    expect(opsSettingsSchema.parse(DEFAULT_OPS_SETTINGS)).toEqual(DEFAULT_OPS_SETTINGS);
    expect(DEFAULT_OPS_SETTINGS.frequencyCap).toMatchObject({ marketingEmailsPer7d: 3, marketingPushPer7d: 1 });
    expect(DEFAULT_OPS_SETTINGS.quietHours).toEqual({ startHour: 9, endHour: 20 });
    expect(DEFAULT_OPS_SETTINGS.storeFees.app_store).toBe(0.15);
  });
});
