import type { SubscriptionView } from "./subscription-types";

type Plan = { plan: "trial" | "monthly" | "annual" | "comp"; limit: number | null; remaining: number | null; subscription?: SubscriptionView | null };
const NAME = { monthly: "Monthly", annual: "Annual" } as const;

/** What someone's plan is, in words. Times are shown as dates in their own time zone. */
export function planSummary(p: Plan, timeZone: string): { title: string; lines: string[] } {
  const day = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone }) : null);
  if (p.plan === "comp") return { title: "Full access", lines: ["Your account includes everything. There's nothing to pay."] };
  const s = p.subscription ?? null;
  const end = day(s?.current_period_end);
  if (p.plan === "trial") {
    const lines = [p.remaining ? `${p.remaining} of ${p.limit} free ${p.remaining === 1 ? "scan" : "scans"} left. One meal counts as one scan.` : `You've used all ${p.limit} free scans.`];
    if (s?.status === "billing_issue") lines.unshift("Apple couldn't renew your subscription. Update your payment method in Manage Subscription to turn it back on.");
    else if (s?.status === "refunded") lines.unshift("Your subscription was refunded and has ended.");
    else if (s?.status === "expired" && end) lines.unshift(`Your subscription ended on ${end}.`);
    return { title: "Free trial", lines };
  }
  const title = NAME[p.plan];
  if (!s || !end) return { title, lines: [] };
  if (s.status === "in_grace" || s.status === "billing_issue") return { title, lines: ["Apple couldn't renew your subscription. Update your payment method in Manage Subscription to keep your plan."] };
  if (s.status === "cancelled_pending" || !s.will_renew) return { title, lines: [`Canceled. You have your plan until ${end}.`] };
  return { title, lines: [`Renews on ${end}.`] };
}
