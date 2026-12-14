"use client";
import { useMemo, useState } from "react";
import { Area, AreaChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CHART_COLORS, chartAxis, chartGrid, chartTooltip, CsvButton, EmptyNote, ErrorNote, KpiGrid, KpiTile, OpsPageHeader, Panel } from "@/components/ops/ui";
import { rangeQuery, useOps, useRangeQuery } from "@/components/ops/context";
import { Segmented, Skeleton, cn } from "@/components/ui/primitives";
import type { RetentionBasis, RetentionResult } from "@/lib/ops/metrics";
import { buildCohorts, dayRetention, heatAlpha } from "@/lib/ops/metrics/math";
import { fmtNum, fmtPct } from "@/lib/ops/format";

const shortDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const WEEKS = Array.from({ length: 13 }, (_, i) => i);

export default function RetentionPage() {
  const { range } = useOps();
  const [basis, setBasis] = useState<RetentionBasis>("app_opened");
  const q = useRangeQuery<RetentionResult>("retention", "/api/ops/metrics/retention", { basis });
  const cohorts = useMemo(() => (q.data ? buildCohorts(q.data.cohorts) : []), [q.data]);
  const day = (n: number) => q.data?.summary.days.find((d) => d.day === n);
  const activity = q.data?.activity ?? [];
  const hasActivity = activity.some((a) => a.mau > 0);
  const last = activity.at(-1);
  const avg = (f: (a: RetentionResult["activity"][number]) => number | null) => {
    const vals = activity.map(f).filter((v): v is number => v !== null);
    return vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : null;
  };
  const basisLabel = basis === "app_opened" ? "opened the app" : "made a scan";

  return (
    <div>
      <OpsPageHeader
        title="Retention & engagement"
        description="Do people keep coming back? Cohorts group users by the week they signed up (UTC)."
        actions={
          <>
            <Segmented
              size="sm"
              value={basis}
              onChange={setBasis}
              options={[
                { value: "app_opened", label: "App opened" },
                { value: "scan_completed", label: "Scan made" },
              ]}
            />
            <CsvButton href={`/api/ops/metrics/retention?${rangeQuery(range, { basis })}`} />
          </>
        }
      />
      {q.isError && <ErrorNote error={q.error} onRetry={() => q.refetch()} />}

      <KpiGrid>
        {[1, 7, 30].map((n) => {
          const d = day(n);
          return (
            <KpiTile
              key={n}
              label={`Day ${n} retention`}
              value={fmtPct(dayRetention(d))}
              hint={d ? `${fmtNum(d.retained)} of ${fmtNum(d.eligible)} ${basisLabel} on day ${n}` : undefined}
              loading={q.isLoading}
            />
          );
        })}
        <KpiTile label="Stickiness (DAU ÷ MAU)" value={fmtPct(last?.stickiness)} hint={last ? `${fmtNum(last.dau)} DAU · ${fmtNum(last.mau)} MAU` : undefined} loading={q.isLoading} />
      </KpiGrid>

      <Panel className="mt-4" title="Weekly cohorts" description={`Share of each sign-up week who ${basisLabel} in week 0–12 after signing up. Faded cells are still in progress.`}>
        {q.isLoading ? (
          <Skeleton className="h-64 w-full" />
        ) : !cohorts.length ? (
          <EmptyNote title="No cohorts yet" body="Cohorts appear once people sign up. App opens are recorded from the app shell (once per day per person)." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-separate border-spacing-0.5 text-xs">
              <caption className="sr-only">Retention by sign-up week</caption>
              <thead>
                <tr className="text-fg-muted">
                  <th scope="col" className="px-2 py-1 text-left font-medium">
                    Week of
                  </th>
                  <th scope="col" className="px-2 py-1 text-right font-medium">
                    Users
                  </th>
                  {WEEKS.map((w) => (
                    <th key={w} scope="col" className="px-1 py-1 text-center font-medium">
                      W{w}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {cohorts.map((c) => (
                  <tr key={c.week}>
                    <th scope="row" className="whitespace-nowrap px-2 py-1 text-left font-medium">
                      {shortDay(c.week)}
                    </th>
                    <td className="px-2 py-1 text-right tabular-nums">{fmtNum(c.size)}</td>
                    {c.cells.map((cell, w) => (
                      <td
                        key={w}
                        className={cn("min-w-11 rounded px-1 py-1.5 text-center tabular-nums", cell && !cell.complete && "italic opacity-70")}
                        style={cell ? { backgroundColor: `rgb(0 102 245 / ${heatAlpha(cell.rate)})`, color: heatAlpha(cell.rate) > 0.5 ? "#fff" : undefined } : undefined}
                        title={cell ? `${fmtNum(cell.active)} of ${fmtNum(c.size)}${cell.complete ? "" : " (in progress)"}` : "Not reached yet"}
                      >
                        {cell ? fmtPct(cell.rate, 0) : ""}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Panel title="Active users" description="DAU, trailing 7-day WAU and 30-day MAU (opened the app, logged a meal or scanned).">
          {q.isLoading ? (
            <Skeleton className="h-60 w-full" />
          ) : !hasActivity ? (
            <EmptyNote title="No activity in this period" body="Activity comes from app opens, meals logged and scans." />
          ) : (
            <div className="h-60" role="img" aria-label="Daily, weekly and monthly active users">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={activity} margin={{ top: 8, right: 8, bottom: 0, left: -16 }}>
                  <CartesianGrid {...chartGrid} />
                  <XAxis dataKey="day" tickFormatter={shortDay} {...chartAxis} minTickGap={24} />
                  <YAxis allowDecimals={false} {...chartAxis} />
                  <Tooltip {...chartTooltip} labelFormatter={(l) => shortDay(String(l))} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Line dataKey="dau" name="DAU" stroke={CHART_COLORS[0]} strokeWidth={2} dot={false} />
                  <Line dataKey="wau" name="WAU" stroke={CHART_COLORS[1]} strokeWidth={2} dot={false} />
                  <Line dataKey="mau" name="MAU" stroke={CHART_COLORS[4]} strokeWidth={2} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </Panel>

        <Panel title="Stickiness" description="DAU ÷ MAU per day. 20%+ is healthy for a daily habit app.">
          {q.isLoading ? (
            <Skeleton className="h-60 w-full" />
          ) : !hasActivity ? (
            <EmptyNote title="No activity in this period" />
          ) : (
            <div className="h-60" role="img" aria-label="Stickiness over time">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={activity} margin={{ top: 8, right: 8, bottom: 0, left: -16 }}>
                  <CartesianGrid {...chartGrid} />
                  <XAxis dataKey="day" tickFormatter={shortDay} {...chartAxis} minTickGap={24} />
                  <YAxis tickFormatter={(v: number) => fmtPct(v, 0)} {...chartAxis} />
                  <Tooltip {...chartTooltip} labelFormatter={(l) => shortDay(String(l))} formatter={(v) => fmtPct(Number(v))} />
                  <Line dataKey="stickiness" name="Stickiness" stroke={CHART_COLORS[0]} strokeWidth={2} dot={false} connectNulls />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </Panel>

        <Panel title="Per active user per day" description={`Average over the period: ${fmtNum(avg((a) => a.scansPerActiveUser), 2)} scans and ${fmtNum(avg((a) => a.mealsPerActiveUser), 2)} meals logged.`}>
          {q.isLoading ? (
            <Skeleton className="h-60 w-full" />
          ) : !hasActivity ? (
            <EmptyNote title="No activity in this period" />
          ) : (
            <div className="h-60" role="img" aria-label="Scans and meals per active user per day">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={activity} margin={{ top: 8, right: 8, bottom: 0, left: -16 }}>
                  <CartesianGrid {...chartGrid} />
                  <XAxis dataKey="day" tickFormatter={shortDay} {...chartAxis} minTickGap={24} />
                  <YAxis {...chartAxis} />
                  <Tooltip {...chartTooltip} labelFormatter={(l) => shortDay(String(l))} formatter={(v) => fmtNum(Number(v), 2)} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Line dataKey="scansPerActiveUser" name="Scans" stroke={CHART_COLORS[0]} strokeWidth={2} dot={false} connectNulls />
                  <Line dataKey="mealsPerActiveUser" name="Meals logged" stroke={CHART_COLORS[2]} strokeWidth={2} dot={false} connectNulls />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </Panel>

        <Panel title="Feature mix" description={`Successful scans by type, per ${q.data?.featureBucket ?? "day"}.`}>
          {q.isLoading ? (
            <Skeleton className="h-60 w-full" />
          ) : !q.data?.featureMix.length ? (
            <EmptyNote title="No scans in this period" body="Photo, label and text scans appear here once people use them." />
          ) : (
            <div className="h-60" role="img" aria-label="Scans by feature over time">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={q.data.featureMix} margin={{ top: 8, right: 8, bottom: 0, left: -16 }}>
                  <CartesianGrid {...chartGrid} />
                  <XAxis dataKey="bucket" tickFormatter={shortDay} {...chartAxis} minTickGap={24} />
                  <YAxis allowDecimals={false} {...chartAxis} />
                  <Tooltip {...chartTooltip} labelFormatter={(l) => shortDay(String(l))} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Area dataKey="photo" name="Photo" stackId="1" stroke={CHART_COLORS[0]} fill={CHART_COLORS[0]} fillOpacity={0.6} />
                  <Area dataKey="label" name="Label" stackId="1" stroke={CHART_COLORS[1]} fill={CHART_COLORS[1]} fillOpacity={0.6} />
                  <Area dataKey="text" name="Text / voice" stackId="1" stroke={CHART_COLORS[2]} fill={CHART_COLORS[2]} fillOpacity={0.6} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}
