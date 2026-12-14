/**
 * Pure revenue math shared by metrics.ts, the Revenue page and tests. The SQL
 * in supabase/migrations/20261214000001_admin_platform.sql implements the same
 * rules over the whole table; keep the two in step.
 */
import type { BillingPeriod } from "./types";

/** Monthly-normalised amount (MRR contribution) of one billing period's price. */
export function monthlyAmount(period: BillingPeriod | string | null | undefined, priceUsd: number): number {
  switch (period) {
    case "monthly":
      return priceUsd;
    case "annual":
      return priceUsd / 12;
    case "weekly":
      return (priceUsd * 52) / 12;
    default:
      return 0; // lifetime / one-off purchases are revenue, not recurring
  }
}

export type MovementKind = "new" | "reactivated" | "expansion" | "contraction" | "churned" | "retained" | "none";

/**
 * Classify one user's MRR change across a month.
 * `paidBefore`: the user had a paid transaction before the month started.
 */
export function classifyMovement(startMrr: number, endMrr: number, paidBefore: boolean): { kind: MovementKind; amount: number } {
  if (startMrr <= 0 && endMrr <= 0) return { kind: "none", amount: 0 };
  if (startMrr <= 0) return { kind: paidBefore ? "reactivated" : "new", amount: endMrr };
  if (endMrr <= 0) return { kind: "churned", amount: startMrr };
  if (endMrr > startMrr) return { kind: "expansion", amount: endMrr - startMrr };
  if (endMrr < startMrr) return { kind: "contraction", amount: startMrr - endMrr };
  return { kind: "retained", amount: 0 };
}

export interface MrrMovementTotals {
  starting: number;
  new: number;
  reactivated: number;
  expansion: number;
  contraction: number;
  churned: number;
  ending: number;
}

/** Sum per-user movements; ending = starting + new + reactivated + expansion − contraction − churned. */
export function summariseMovements(users: Array<{ start: number; end: number; paidBefore: boolean }>): MrrMovementTotals {
  const t: MrrMovementTotals = { starting: 0, new: 0, reactivated: 0, expansion: 0, contraction: 0, churned: 0, ending: 0 };
  for (const u of users) {
    t.starting += Math.max(0, u.start);
    t.ending += Math.max(0, u.end);
    const m = classifyMovement(u.start, u.end, u.paidBefore);
    if (m.kind === "new" || m.kind === "reactivated" || m.kind === "expansion" || m.kind === "contraction" || m.kind === "churned") t[m.kind] += m.amount;
  }
  return t;
}

/**
 * Convert a churn rate observed over `days` into a 30-day (monthly) rate,
 * assuming a constant hazard: 1 − (1 − r)^(30 / days).
 */
export function monthlyChurnRate(rate: number | null | undefined, days: number): number | null {
  if (rate === null || rate === undefined || !Number.isFinite(rate) || days <= 0) return null;
  const r = Math.min(Math.max(rate, 0), 1);
  if (r === 1) return 1;
  return 1 - Math.pow(1 - r, 30 / days);
}

/** (net revenue − AI cost) ÷ net revenue, or null without revenue. */
export function grossMargin(netUsd: number, aiCostUsd: number): number | null {
  if (!Number.isFinite(netUsd) || netUsd <= 0) return null;
  return (netUsd - aiCostUsd) / netUsd;
}

/**
 * LTV = ARPU × gross margin ÷ monthly churn. Null when any input is missing
 * or churn is zero (no observed churn → LTV is not estimable yet).
 */
export function computeLtv(arpuMonthly: number | null, margin: number | null, monthlyChurn: number | null): number | null {
  if (arpuMonthly === null || margin === null || monthlyChurn === null) return null;
  if (!Number.isFinite(arpuMonthly) || !Number.isFinite(margin) || !(monthlyChurn > 0)) return null;
  return (arpuMonthly * margin) / monthlyChurn;
}

export const LTV_FORMULA = "LTV = ARPU × gross margin ÷ monthly churn";
