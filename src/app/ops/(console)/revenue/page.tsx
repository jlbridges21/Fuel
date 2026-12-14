"use client";
import Link from "next/link";
import { useState } from "react";
import { Bar, BarChart, CartesianGrid, ComposedChart, Legend, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { rangeQuery, useOps, useRangeQuery } from "@/components/ops/context";
import { CHART_COLORS, chartAxis, chartGrid, chartTooltip, CsvButton, EmptyNote, ErrorNote, KpiGrid, KpiTile, NotConfigured, OpsPageHeader, Panel, Stat } from "@/components/ops/ui";
import { Segmented, Skeleton } from "@/components/ui/primitives";
import type { MrrMovement, RevenuePeriod } from "@/lib/ops/billing/metrics";
import { fmtNum, fmtPct, fmtUsd, pctChange } from "@/lib/ops/format";

interface RevenueResponse {
  configured: { revenuecat: boolean; revenuecatApi: boolean };
  range: { start: string; end: string; label: string };
  current: RevenuePeriod;
  previous: RevenuePeriod | null;
  hasData: boolean;
  movements: MrrMovement[];
}

const PLAN_LABEL: Record<string, string> = { monthly: "Monthly", annual: "Annual", weekly: "Weekly", other: "Other" };
const monthLabel = (m: string) => new Date(`${m.slice(0, 7)}-01T00:00:00Z`).toLocaleString("en-US", { month: "short", year: "2-digit", timeZone: "UTC" });
const money = (n: number | null | undefined) => fmtUsd(n, { cents: true });

export default function RevenuePage() {
  const { range } = useOps();
  const [months, setMonths] = useState<"6" | "12" | "24">("12");
  const q = useRangeQuery<RevenueResponse>("revenue", "/api/ops/revenue", { months });
  const d = q.data;
  const c = d?.current;
  const p = d?.previous ?? null;
  const loading = q.isLoading;
  const delta = (pick: (x: RevenuePeriod) => number | null) => (c && p ? pctChange(pick(c), pick(p)) : null);

  const waterfall = (d?.movements ?? []).map((m) => ({
    month: monthLabel(m.month),
    New: m.newMrr,
    Reactivated: m.reactivatedMrr,
    Expansion: m.expansionMrr,
    Contraction: -m.contractionMrr,
    Churned: -m.churnedMrr,
    "Ending MRR": m.endingMrr,
  }));
  const plans = Object.entries(c?.byPlan ?? {}).map(([k, v]) => ({ plan: PLAN_LABEL[k] ?? k, subscribers: v.subscribers, mrr: v.mrr }));
  const cohorts = (c?.cohorts ?? []).map((r) => ({ month: monthLabel(r.month), Signups: r.signups, Paid: r.converted, rate: r.rate }));

  return (
    <div>
      <OpsPageHeader
        title="Revenue"
        description="Subscriptions from the App Store and Google Play via RevenueCat. Production purchases only; sandbox tests are excluded. MRR is the gross price per month (annual ÷ 12)."
        actions={<CsvButton href={`/api/ops/revenue?${rangeQuery(range, { months })}`} label="Export MRR movements" />}
      />

      {d && !d.configured.revenuecat && (
        <NotConfigured what="RevenueCat webhook" env="REVENUECAT_WEBHOOK_AUTH">
          Then point RevenueCat → Integrations → Webhooks at <code className="rounded bg-muted px-1 py-0.5 text-xs">/api/webhooks/revenuecat</code> with the same Authorization value.
        </NotConfigured>
      )}
      {q.isError && <ErrorNote error={q.error} onRetry={() => q.refetch()} />}
      {d && !d.hasData && (
        <div className="mb-4">
          <EmptyNote title="No revenue yet" body="No revenue yet — RevenueCat starts sending events once the App Store/Play build calls Purchases.logIn(userId). Purchases from users we can't match show up under Billing → Unmatched events." />
        </div>
      )}

      <KpiGrid>
        <KpiTile label="MRR" value={fmtUsd(c?.mrr, { cents: true })} delta={pctChange(c?.mrr, c?.mrrStart)} hint={c ? `was ${fmtUsd(c.mrrStart)} at the start` : undefined} loading={loading} />
        <KpiTile label="ARR" value={fmtUsd(c?.arr, { compact: true })} hint="MRR × 12" loading={loading} />
        <KpiTile label="Paying subscribers" value={fmtNum(c?.subscribers)} delta={pctChange(c?.subscribers, c?.subscribersStart)} hint={c ? `+${fmtNum(c.newSubscribers)} new, −${fmtNum(c.churnedSubscribers)} churned` : undefined} loading={loading} />
        <KpiTile label="Net revenue" value={money(c?.netUsd)} delta={delta((x) => x.netUsd)} hint="after store fees and refunds" loading={loading} />
        <KpiTile label="Gross revenue" value={money(c?.grossUsd)} delta={delta((x) => x.grossUsd)} hint={c ? `${fmtNum(c.payments)} payments` : undefined} loading={loading} />
        <KpiTile label="ARPU" value={money(c?.arpu)} delta={delta((x) => x.arpu)} hint="MRR ÷ paying subscribers" loading={loading} />
        <KpiTile label="LTV" value={money(c?.ltv)} delta={delta((x) => x.ltv)} hint={c && c.ltv === null ? "needs revenue and observed churn" : "ARPU × margin ÷ churn"} loading={loading} />
        <KpiTile label="Monthly churn" value={fmtPct(c?.monthlyChurn)} delta={delta((x) => x.monthlyChurn)} goodWhenUp={false} hint="subscribers lost, 30-day rate" loading={loading} />
        <KpiTile label="Revenue churn" value={fmtPct(c?.revenueChurn)} delta={delta((x) => x.revenueChurn)} goodWhenUp={false} hint="(churned + contraction) ÷ starting MRR" loading={loading} />
        <KpiTile label="Refund rate" value={fmtPct(c?.refundRate)} delta={delta((x) => x.refundRate)} goodWhenUp={false} hint={c ? `${fmtNum(c.refunds)} refunds, ${money(c.refundsUsd)}` : undefined} loading={loading} />
        <KpiTile label="Trial → paid" value={fmtPct(c?.trialToPaid.rate)} delta={delta((x) => x.trialToPaid.rate)} hint={c ? `${fmtNum(c.trialToPaid.converted)} of ${fmtNum(c.trialToPaid.signups)} sign-ups` : undefined} loading={loading} />
        <KpiTile label="Gross margin" value={fmtPct(c?.grossMargin)} delta={delta((x) => x.grossMargin)} hint="(net − all AI cost) ÷ net" loading={loading} />
      </KpiGrid>

      <Panel
        className="mt-4"
        title="MRR movements"
        description="Per calendar month (UTC): new, reactivated and expansion MRR add; contraction and churn subtract. The line is MRR at the end of each month."
        actions={<Segmented size="sm" value={months} onChange={setMonths} options={[{ value: "6", label: "6 mo" }, { value: "12", label: "12 mo" }, { value: "24", label: "24 mo" }]} />}
      >
        {loading ? (
          <Skeleton className="h-72 w-full" />
        ) : !waterfall.some((m) => m["Ending MRR"] || m.New || m.Churned) ? (
          <EmptyNote title="No MRR history yet" body="Bars appear after the first paid subscription renews or starts." />
        ) : (
          <div className="h-72" role="img" aria-label="Monthly MRR movements chart">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={waterfall} stackOffset="sign" margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid {...chartGrid} />
                <XAxis dataKey="month" {...chartAxis} />
                <YAxis {...chartAxis} tickFormatter={(v: number) => fmtUsd(v, { compact: true })} width={56} />
                <Tooltip {...chartTooltip} formatter={(v) => fmtUsd(Number(v), { cents: true })} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <ReferenceLine y={0} stroke="var(--border)" />
                <Bar dataKey="New" stackId="m" fill={CHART_COLORS[0]} />
                <Bar dataKey="Reactivated" stackId="m" fill={CHART_COLORS[5]} />
                <Bar dataKey="Expansion" stackId="m" fill={CHART_COLORS[1]} />
                <Bar dataKey="Contraction" stackId="m" fill={CHART_COLORS[2]} />
                <Bar dataKey="Churned" stackId="m" fill={CHART_COLORS[3]} />
                <Line dataKey="Ending MRR" type="monotone" stroke={CHART_COLORS[4]} strokeWidth={2} dot={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        )}
      </Panel>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Panel title="Active subscribers by plan" description="Paying at the end of the range">
          {loading ? (
            <Skeleton className="h-32 w-full" />
          ) : !plans.length ? (
            <EmptyNote title="No paying subscribers" />
          ) : (
            <ul className="space-y-2 text-sm">
              {plans.map((r) => (
                <li key={r.plan} className="flex items-center justify-between gap-3">
                  <span className="font-medium">{r.plan}</span>
                  <span className="tabular-nums text-fg-muted">
                    {fmtNum(r.subscribers)} · {fmtUsd(r.mrr, { cents: true })} MRR
                  </span>
                </li>
              ))}
            </ul>
          )}
          {c && Object.keys(c.subscriptionsByStatus).length > 0 && (
            <div className="mt-4 border-t border-line pt-3">
              <div className="mb-1 text-xs font-medium text-fg-muted">All subscriptions now, by status</div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                {Object.entries(c.subscriptionsByStatus).map(([s, n]) => (
                  <span key={s}>
                    {s.replace(/_/g, " ")}: <span className="font-semibold tabular-nums">{fmtNum(n)}</span>
                  </span>
                ))}
              </div>
            </div>
          )}
        </Panel>

        <Panel title="Monthly vs annual" description="Gross sales in the range">
          {loading || !c ? (
            <Skeleton className="h-32 w-full" />
          ) : c.grossUsd === 0 ? (
            <EmptyNote title="No sales in this period" />
          ) : (
            <MixBar
              parts={[
                { label: "Monthly", value: c.mix.monthlyGrossUsd, color: CHART_COLORS[0] },
                { label: "Annual", value: c.mix.annualGrossUsd, color: CHART_COLORS[1] },
                { label: "One-off", value: c.mix.otherGrossUsd, color: CHART_COLORS[6] },
              ]}
            />
          )}
        </Panel>

        <Panel title="Gross vs net" description="Where the money goes">
          {loading || !c ? (
            <Skeleton className="h-32 w-full" />
          ) : (
            <dl className="space-y-1.5 text-sm">
              <Row label="Gross sales" value={money(c.grossUsd)} />
              <Row label="Store fees" value={`− ${money(c.storeFeesUsd)}`} muted />
              <Row label="Refunds" value={`− ${money(c.refundsUsd)}`} muted />
              <div className="border-t border-line pt-1.5">
                <Row label="Net revenue" value={money(c.netUsd)} strong />
              </div>
              <Row label="AI cost (all users)" value={`− ${money(c.aiCostUsd)}`} muted />
              <Row label="After AI cost" value={money(c.netUsd - c.aiCostUsd)} strong />
            </dl>
          )}
        </Panel>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Panel title="Lifetime value" description="LTV = ARPU × gross margin ÷ monthly churn">
          {loading || !c ? (
            <Skeleton className="h-32 w-full" />
          ) : (
            <div className="space-y-3 text-sm">
              <div className="text-2xl font-semibold tabular-nums">{money(c.ltv)}</div>
              <div className="rounded-xl bg-muted px-3 py-2 font-mono text-xs">
                {money(c.arpu)} × {fmtPct(c.payingGrossMargin)} ÷ {fmtPct(c.monthlyChurn, 2)}
              </div>
              <ul className="space-y-1 text-xs text-fg-muted">
                <li>ARPU: MRR ÷ paying subscribers at the end of the range.</li>
                <li>Gross margin: (net revenue − AI cost of paying users) ÷ net revenue ({money(c.aiCostPayingUsd)} AI cost).</li>
                <li>Monthly churn: subscribers lost ÷ subscribers at the start, as a 30-day rate.</li>
                {c.ltv === null && <li className="text-warning">Not enough data yet: needs net revenue and at least one churned subscriber in the range.</li>}
              </ul>
            </div>
          )}
        </Panel>

        <Panel title="Churn" description={d?.range.label}>
          {loading || !c ? (
            <Skeleton className="h-32 w-full" />
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <Stat label="Logo churn (range)" value={fmtPct(c.logoChurn)} />
              <Stat label="Logo churn (monthly)" value={fmtPct(c.monthlyChurn)} />
              <Stat label="Revenue churn" value={fmtPct(c.revenueChurn)} />
              <Stat label="Churned subscribers" value={fmtNum(c.churnedSubscribers)} />
              <Stat label="Churned MRR" value={money(c.movement.churnedMrr)} />
              <Stat label="Contraction MRR" value={money(c.movement.contractionMrr)} />
              <Stat label="Expansion MRR" value={money(c.movement.expansionMrr)} />
              <Stat label="Reactivated" value={`${fmtNum(c.reactivatedSubscribers)} · ${money(c.movement.reactivatedMrr)}`} />
            </div>
          )}
        </Panel>

        <Panel title="Refunds" description={d?.range.label}>
          {loading || !c ? (
            <Skeleton className="h-32 w-full" />
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <Stat label="Refunds" value={fmtNum(c.refunds)} />
              <Stat label="Refunded" value={money(c.refundsUsd)} />
              <Stat label="Refund rate" value={fmtPct(c.refundRate)} />
              <Stat label="Payments" value={fmtNum(c.payments)} />
              <div className="col-span-2 text-xs text-fg-muted">
                Refund rate = refunds ÷ payments in the range. See each one in{" "}
                <Link href="/billing" className="text-primary hover:underline">
                  Billing → Transactions
                </Link>
                .
              </div>
            </div>
          )}
        </Panel>
      </div>

      <Panel className="mt-4" title="Trial → paid by sign-up month" description="Share of each month's sign-ups who have paid at least once (so far). Recent months are still converting.">
        {loading ? (
          <Skeleton className="h-60 w-full" />
        ) : !cohorts.some((r) => r.Signups > 0) ? (
          <EmptyNote title="No sign-ups in this period" />
        ) : (
          <>
            <div className="h-60" role="img" aria-label="Sign-ups and paid conversions by sign-up month">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={cohorts} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid {...chartGrid} />
                  <XAxis dataKey="month" {...chartAxis} />
                  <YAxis {...chartAxis} allowDecimals={false} width={40} />
                  <Tooltip {...chartTooltip} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="Signups" fill={CHART_COLORS[6]} radius={[4, 4, 0, 0]} />
                  <Bar dataKey="Paid" fill={CHART_COLORS[1]} radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-fg-muted">
              {cohorts.map((r) => (
                <span key={r.month}>
                  {r.month}: <span className="font-semibold text-fg">{fmtPct(r.rate)}</span>
                </span>
              ))}
              {c?.trialToPaid.medianDaysToPaid !== null && c?.trialToPaid.medianDaysToPaid !== undefined && <span>Median time to pay: {fmtNum(c.trialToPaid.medianDaysToPaid, 1)} days</span>}
            </div>
          </>
        )}
      </Panel>
    </div>
  );
}

function Row({ label, value, muted, strong }: { label: string; value: string; muted?: boolean; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className={muted ? "text-fg-muted" : undefined}>{label}</dt>
      <dd className={`tabular-nums ${strong ? "font-semibold" : ""} ${muted ? "text-fg-muted" : ""}`}>{value}</dd>
    </div>
  );
}

function MixBar({ parts }: { parts: Array<{ label: string; value: number; color: string }> }) {
  const total = parts.reduce((s, p) => s + p.value, 0) || 1;
  const shown = parts.filter((p) => p.value > 0);
  return (
    <div>
      <div className="flex h-3 overflow-hidden rounded-full bg-muted" role="img" aria-label={shown.map((p) => `${p.label} ${fmtPct(p.value / total)}`).join(", ")}>
        {shown.map((p) => (
          <div key={p.label} style={{ width: `${(p.value / total) * 100}%`, background: p.color }} />
        ))}
      </div>
      <ul className="mt-3 space-y-1.5 text-sm">
        {parts.map((p) => (
          <li key={p.label} className="flex items-center justify-between gap-3">
            <span className="inline-flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: p.color }} aria-hidden />
              {p.label}
            </span>
            <span className="tabular-nums text-fg-muted">
              {fmtUsd(p.value, { cents: true })} · {fmtPct(p.value / total)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
