/**
 * Pure analytics helpers shared by the metrics getters, the dashboard pages and
 * tests. No I/O, safe on client and server.
 */

/** A KPI value for the selected period and the period before it. */
export interface KpiValue {
  current: number | null;
  /** null when there is no previous period ("All time") or the metric is point-in-time only. */
  previous: number | null;
  /** Relative change (0.25 = +25%), null when previous is null/0. */
  change: number | null;
}

export function num(v: unknown): number {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : 0;
}

export function ratio(a: number | null | undefined, b: number | null | undefined): number | null {
  if (a === null || a === undefined || b === null || b === undefined || !Number.isFinite(a) || !Number.isFinite(b) || b === 0) return null;
  return a / b;
}

export function kpi(current: number | null, previous: number | null = null): KpiValue {
  let change: number | null = null;
  if (current !== null && previous !== null && Number.isFinite(current) && Number.isFinite(previous) && previous !== 0) {
    change = (current - previous) / Math.abs(previous);
  }
  return { current, previous, change };
}

/** Gross margin = (net revenue − AI cost) / net revenue; null without revenue. */
export function grossMargin(netRevenue: number, aiCost: number): number | null {
  return netRevenue > 0 ? (netRevenue - aiCost) / netRevenue : null;
}

// ---------------------------------------------------------------- Funnel

export const FUNNEL_STEPS = [
  { key: "install", label: "Installed the app" },
  { key: "signed_up", label: "Signed up" },
  { key: "onboarding_completed", label: "Finished onboarding" },
  { key: "first_scan", label: "First scan" },
  { key: "fifth_scan", label: "5 scans" },
  { key: "paywall_viewed", label: "Saw the paywall" },
  { key: "trial_limit_reached", label: "Used all trial scans" },
  { key: "paid", label: "Paid" },
] as const;
export type FunnelStepKey = (typeof FUNNEL_STEPS)[number]["key"];

export interface FunnelStepRaw {
  key: string;
  reached: number;
  in_order: number;
  median_seconds: number | null;
}

export interface FunnelStep {
  key: string;
  label: string;
  count: number;
  /** Share of the previous step (null for the first). */
  stepRate: number | null;
  /** Share of sign-ups (or of the first step when install isn't counted). */
  overallRate: number | null;
  /** Median seconds since the previous step. */
  medianSeconds: number | null;
}

/**
 * Turn raw step counts into display rows. `inOrder` picks the strict count
 * (every earlier step reached) instead of "ever reached". The install step is
 * dropped when installs aren't tracked yet.
 */
export function buildFunnel(raw: FunnelStepRaw[], opts: { inOrder: boolean; includeInstall: boolean }): FunnelStep[] {
  const byKey = new Map(raw.map((r) => [r.key, r]));
  const steps = FUNNEL_STEPS.filter((s) => opts.includeInstall || s.key !== "install");
  const signups = num(byKey.get("signed_up")?.reached);
  const out: FunnelStep[] = [];
  steps.forEach((s, i) => {
    const r = byKey.get(s.key);
    const count = num(opts.inOrder ? r?.in_order : r?.reached);
    const prev = i > 0 ? out[i - 1].count : null;
    out.push({
      key: s.key,
      label: s.label,
      count,
      stepRate: prev === null ? null : ratio(count, prev),
      overallRate: ratio(count, signups),
      medianSeconds: i === 0 || r?.median_seconds === null || r?.median_seconds === undefined ? null : num(r.median_seconds),
    });
  });
  return out;
}

/** 90 → "1.5 min", 7200 → "2 h", 200000 → "2.3 days". */
export function fmtDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0) return "—";
  const trim = (n: number) => (n >= 10 ? Math.round(n).toString() : n.toFixed(1).replace(/\.0$/, ""));
  if (seconds < 60) return `${Math.round(seconds)} s`;
  if (seconds < 3600) return `${trim(seconds / 60)} min`;
  if (seconds < 172_800) return `${trim(seconds / 3600)} h`;
  return `${trim(seconds / 86_400)} days`;
}

// ---------------------------------------------------------------- Retention

export interface CohortCellRaw {
  cohort_week: string;
  cohort_size: number;
  week_offset: number;
  active_users: number;
  available: boolean;
  complete: boolean;
}

export interface CohortRow {
  week: string;
  size: number;
  /** Index = week offset 0..12. null = that week hasn't started for this cohort. */
  cells: Array<{ rate: number | null; active: number; complete: boolean } | null>;
}

/** Group the flat SQL rows into one row per cohort, newest first. */
export function buildCohorts(raw: CohortCellRaw[], weeks = 13): CohortRow[] {
  const map = new Map<string, CohortRow>();
  for (const r of raw) {
    let row = map.get(r.cohort_week);
    if (!row) {
      row = { week: r.cohort_week, size: num(r.cohort_size), cells: Array.from({ length: weeks }, () => null) };
      map.set(r.cohort_week, row);
    }
    if (r.week_offset >= 0 && r.week_offset < weeks && r.available) {
      const active = num(r.active_users);
      row.cells[r.week_offset] = { rate: ratio(active, row.size), active, complete: r.complete };
    }
  }
  return [...map.values()].sort((a, b) => (a.week < b.week ? 1 : -1));
}

/** Background opacity (0.06–0.9) for a retention heatmap cell. */
export function heatAlpha(rate: number | null | undefined): number {
  if (rate === null || rate === undefined || !Number.isFinite(rate)) return 0;
  const r = Math.min(1, Math.max(0, rate));
  return Math.round((0.06 + 0.84 * Math.sqrt(r)) * 100) / 100;
}

/** Day-N retention: retained / eligible, null when nobody is eligible yet. */
export function dayRetention(d: { eligible: number; retained: number } | undefined): number | null {
  if (!d) return null;
  return ratio(num(d.retained), num(d.eligible));
}

// ---------------------------------------------------------------- Acquisition economics

/** Customer acquisition cost: spend ÷ paying customers acquired. */
export function cac(spendUsd: number, paidCustomers: number): number | null {
  if (!(spendUsd > 0)) return null;
  return paidCustomers > 0 ? spendUsd / paidCustomers : null;
}

/** Cost per sign-up. */
export function costPerSignup(spendUsd: number, signups: number): number | null {
  if (!(spendUsd > 0)) return null;
  return signups > 0 ? spendUsd / signups : null;
}

/** Months to earn back CAC from monthly revenue per paying customer (net of store fees). */
export function paybackMonths(cacUsd: number | null, monthlyRevenuePerCustomer: number | null): number | null {
  if (cacUsd === null || monthlyRevenuePerCustomer === null || !(monthlyRevenuePerCustomer > 0)) return null;
  return cacUsd / monthlyRevenuePerCustomer;
}

/** Lower-cased channel key used to match marketing_spend.channel to an attribution source. */
export function channelKey(s: string | null | undefined): string {
  return (s ?? "").trim().toLowerCase();
}
