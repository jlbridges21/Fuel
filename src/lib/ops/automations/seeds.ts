import type { FlowEdge, FlowGraph, FlowNode } from "./graph";
import type { FlowSettings } from "./settings";

/**
 * The seven starter flows. Source of truth for the SQL seed in
 * supabase/migrations/20261214000006_ops_automations.sql (a unit test checks
 * they match). Email nodes reference templates as "seed:<email_templates.seed_key>";
 * the migration swaps those for real ids.
 */
export interface SeedFlow {
  seed_key: string;
  name: string;
  description: string;
  graph: FlowGraph;
  settings: FlowSettings;
}

const X = 260;
const STEP = 150;
const p = (col: number, row: number) => ({ x: X + col * 300, y: row * STEP });
const e = (source: string, target: string, sourceHandle = "out"): FlowEdge => ({ id: `e_${source}_${sourceHandle}`, source, sourceHandle, target });
const exit = (id: string, col: number, row: number): FlowNode => ({ id, type: "exit", position: p(col, row), data: {} });
const email = (id: string, tpl: string, col: number, row: number): FlowNode => ({ id, type: "send_email", position: p(col, row), data: { template_id: `seed:${tpl}` } });
const waitDays = (id: string, days: number, col: number, row: number): FlowNode => ({ id, type: "wait", position: p(col, row), data: { kind: "duration", amount: days, unit: "days" } });

const marketing = (goal: string | null, reentry: FlowSettings["reentry"] = { mode: "once" }): FlowSettings => ({
  goal: goal ? { event: goal, window_days: 7 } : null,
  reentry,
  audience_segment_id: null,
  apply_caps: true,
});
const transactional = (goal: string | null, reentry: FlowSettings["reentry"] = { mode: "once" }): FlowSettings => ({ ...marketing(goal, reentry), apply_caps: false });

export const SEED_FLOWS: SeedFlow[] = [
  {
    seed_key: "flow_trial_nurture",
    name: "Trial nurture",
    description: "New sign-ups: nudge a first scan, celebrate early momentum, or share tips.",
    settings: marketing("trial_converted"),
    graph: {
      nodes: [
        { id: "trigger", type: "trigger", position: p(0, 0), data: { kind: "signed_up" } },
        waitDays("wait_1d", 1, 0, 1),
        {
          id: "check_scans",
          type: "branch",
          position: p(0, 2),
          data: {
            branches: [
              { id: "no_scans", label: "No scans yet", rule: { type: "group", op: "and", conditions: [{ type: "fact", field: "scans_used", operator: "eq", value: 0 }] } },
              { id: "on_a_roll", label: "10+ scans", rule: { type: "group", op: "and", conditions: [{ type: "fact", field: "scans_used", operator: "gte", value: 10 }] } },
            ],
          },
        },
        email("email_first_scan", "tpl_first_scan", -1, 3),
        waitDays("wait_2d", 2, -1, 4),
        {
          id: "still_zero",
          type: "branch",
          position: p(-1, 5),
          data: { branches: [{ id: "still_none", label: "Still no scans", rule: { type: "group", op: "and", conditions: [{ type: "fact", field: "scans_used", operator: "eq", value: 0 }] } }] },
        },
        {
          id: "push_nudge",
          type: "send_push",
          position: p(-1.5, 6),
          data: { title: "Your first scan takes 5 seconds", body: "Point your camera at your next meal — we'll do the counting.", url: "/", fallback_email_template_id: null, fallback_after_hours: null },
        },
        exit("exit_nudge", -1.5, 7),
        exit("exit_scanned", -0.5, 6),
        email("email_on_a_roll", "tpl_on_a_roll", 0, 3),
        exit("exit_roll", 0, 4),
        email("email_tips", "tpl_three_tips", 1, 3),
        exit("exit_tips", 1, 4),
      ],
      edges: [
        e("trigger", "wait_1d"),
        e("wait_1d", "check_scans"),
        e("check_scans", "email_first_scan", "no_scans"),
        e("check_scans", "email_on_a_roll", "on_a_roll"),
        e("check_scans", "email_tips", "else"),
        e("email_first_scan", "wait_2d"),
        e("wait_2d", "still_zero"),
        e("still_zero", "push_nudge", "still_none"),
        e("still_zero", "exit_scanned", "else"),
        e("push_nudge", "exit_nudge"),
        e("email_on_a_roll", "exit_roll"),
        e("email_tips", "exit_tips"),
      ],
    },
  },
  {
    seed_key: "flow_trial_warning",
    name: "Trial limit warning",
    description: "10 scans left: show what the plans include before they run out.",
    settings: marketing("trial_converted"),
    graph: {
      nodes: [{ id: "trigger", type: "trigger", position: p(0, 0), data: { kind: "trial_limit", which: "warning" } }, email("email_10_left", "tpl_10_left", 0, 1), exit("exit", 0, 2)],
      edges: [e("trigger", "email_10_left"), e("email_10_left", "exit")],
    },
  },
  {
    seed_key: "flow_trial_reached",
    name: "Trial limit reached",
    description: "Used every free scan: explain the plans now, then the annual value two days later.",
    settings: marketing("trial_converted"),
    graph: {
      nodes: [
        { id: "trigger", type: "trigger", position: p(0, 0), data: { kind: "trial_limit", which: "reached" } },
        email("email_limit", "tpl_limit_reached", 0, 1),
        waitDays("wait_2d", 2, 0, 2),
        {
          id: "check_paid",
          type: "branch",
          position: p(0, 3),
          data: { branches: [{ id: "still_trial", label: "Not converted", rule: { type: "group", op: "and", conditions: [{ type: "fact", field: "plan", operator: "eq", value: "trial" }] } }] },
        },
        email("email_annual", "tpl_annual_value", -0.5, 4),
        exit("exit_annual", -0.5, 5),
        exit("exit_paid", 0.5, 4),
      ],
      edges: [e("trigger", "email_limit"), e("email_limit", "wait_2d"), e("wait_2d", "check_paid"), e("check_paid", "email_annual", "still_trial"), e("check_paid", "exit_paid", "else"), e("email_annual", "exit_annual")],
    },
  },
  {
    seed_key: "flow_winback_inactive",
    name: "Inactivity win-back",
    description: "Three days without opening the app: a friendly push, then an email if they're still away.",
    settings: marketing("app_opened", { mode: "after_days", days: 30 }),
    graph: {
      nodes: [
        { id: "trigger", type: "trigger", position: p(0, 0), data: { kind: "inactivity", events: ["app_opened"], days: 3 } },
        {
          id: "push_miss_you",
          type: "send_push",
          position: p(0, 1),
          data: { title: "Your meals miss you", body: "Snap one photo and you're back on track — it takes 5 seconds.", url: "/", fallback_email_template_id: null, fallback_after_hours: null },
        },
        waitDays("wait_2d", 2, 0, 2),
        {
          id: "still_away",
          type: "branch",
          position: p(0, 3),
          data: { branches: [{ id: "inactive", label: "Still inactive", rule: { type: "group", op: "and", conditions: [{ type: "enrollment_event", event: "app_opened", operator: "did_not" }] } }] },
        },
        email("email_winback", "tpl_winback_inactive", -0.5, 4),
        exit("exit_email", -0.5, 5),
        exit("exit_back", 0.5, 4),
      ],
      edges: [e("trigger", "push_miss_you"), e("push_miss_you", "wait_2d"), e("wait_2d", "still_away"), e("still_away", "email_winback", "inactive"), e("still_away", "exit_back", "else"), e("email_winback", "exit_email")],
    },
  },
  {
    seed_key: "flow_billing_issue",
    name: "Billing issue",
    description: "Payment failed: ask them to update their payment method, with one reminder.",
    settings: transactional("subscription_renewed", { mode: "after_days", days: 30 }),
    graph: {
      nodes: [
        { id: "trigger", type: "trigger", position: p(0, 0), data: { kind: "subscription", event: "billing_issue" } },
        email("email_billing_1", "tpl_billing_issue_1", 0, 1),
        waitDays("wait_3d", 3, 0, 2),
        {
          id: "still_issue",
          type: "branch",
          position: p(0, 3),
          data: { branches: [{ id: "unresolved", label: "Still failing", rule: { type: "group", op: "and", conditions: [{ type: "fact", field: "subscription_status", operator: "eq", value: "billing_issue" }] } }] },
        },
        email("email_billing_2", "tpl_billing_issue_2", -0.5, 4),
        exit("exit_reminded", -0.5, 5),
        exit("exit_fixed", 0.5, 4),
      ],
      edges: [e("trigger", "email_billing_1"), e("email_billing_1", "wait_3d"), e("wait_3d", "still_issue"), e("still_issue", "email_billing_2", "unresolved"), e("still_issue", "exit_fixed", "else"), e("email_billing_2", "exit_reminded")],
    },
  },
  {
    seed_key: "flow_cancel_winback",
    name: "Cancellation win-back",
    description: "Three days after cancelling: ask one question — why did you cancel?",
    settings: marketing(null, { mode: "after_days", days: 90 }),
    graph: {
      nodes: [
        { id: "trigger", type: "trigger", position: p(0, 0), data: { kind: "subscription", event: "cancelled" } },
        waitDays("wait_3d", 3, 0, 1),
        email("email_survey", "tpl_cancel_survey", 0, 2),
        exit("exit", 0, 3),
      ],
      edges: [e("trigger", "wait_3d"), e("wait_3d", "email_survey"), e("email_survey", "exit")],
    },
  },
  {
    seed_key: "flow_welcome_paid",
    name: "Welcome to paid",
    description: "Thank new subscribers and share tips to get the most from their plan.",
    settings: transactional(null),
    graph: {
      nodes: [{ id: "trigger", type: "trigger", position: p(0, 0), data: { kind: "subscription", event: "started" } }, email("email_welcome", "tpl_welcome_paid", 0, 1), exit("exit", 0, 2)],
      edges: [e("trigger", "email_welcome"), e("email_welcome", "exit")],
    },
  },
];

export const SEED_TEMPLATE_KEYS = [
  "tpl_first_scan",
  "tpl_on_a_roll",
  "tpl_three_tips",
  "tpl_10_left",
  "tpl_limit_reached",
  "tpl_annual_value",
  "tpl_winback_inactive",
  "tpl_billing_issue_1",
  "tpl_billing_issue_2",
  "tpl_cancel_survey",
  "tpl_welcome_paid",
] as const;
