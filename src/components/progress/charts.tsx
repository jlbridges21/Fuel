"use client";
import { format, parseISO } from "date-fns";
import { Bar, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Scatter, Tooltip, XAxis, YAxis } from "recharts";

const axis = { fontSize: 11, fill: "var(--text-subtle)" };
const tooltipStyle = { background: "var(--bg-elevated)", border: "1px solid var(--border)", borderRadius: 12, fontSize: 12, color: "var(--text)" };
const fmtDay = (d: string) => format(parseISO(d), "M/d");

export interface DailyPoint {
  date: string;
  value: number | null;
  target: number | null;
}

/** Daily bars with target line. Unlogged days have no bar (not zero). */
export function DailyBarChart({ data, color, unit, height = 200 }: { data: DailyPoint[]; color: string; unit: string; height?: number }) {
  const target = data.find((d) => d.target)?.target ?? null;
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={data} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 3" />
        <XAxis dataKey="date" tickFormatter={fmtDay} tick={axis} tickLine={false} axisLine={false} minTickGap={16} />
        <YAxis tick={axis} tickLine={false} axisLine={false} width={44} tickFormatter={(v) => Number(v).toLocaleString()} />
        <Tooltip
          contentStyle={tooltipStyle}
          cursor={{ fill: "var(--card-muted)" }}
          labelFormatter={(d) => format(parseISO(String(d)), "EEE, MMM d")}
          formatter={(v, name) => (v === null || v === undefined ? ["Not logged", ""] : [`${Math.round(Number(v)).toLocaleString()} ${unit}`, name === "target" ? "Target" : "Eaten"])}
        />
        <Bar dataKey="value" fill={color} radius={[6, 6, 0, 0]} maxBarSize={28} isAnimationActive />
        <Line type="stepAfter" dataKey="target" stroke="var(--text-subtle)" strokeDasharray="4 4" dot={false} strokeWidth={1.5} />
        {target && data.every((d) => d.target === target) ? <ReferenceLine y={target} stroke="transparent" /> : null}
      </ComposedChart>
    </ResponsiveContainer>
  );
}

export interface WeightChartPoint {
  date: string;
  weight: number;
  trend: number;
}

export function WeightChart({ data, target, unit, height = 220, showTrend = true }: { data: WeightChartPoint[]; target: number | null; unit: string; height?: number; showTrend?: boolean }) {
  const vals = data.flatMap((d) => [d.weight, d.trend]).concat(target ? [target] : []);
  const min = Math.floor(Math.min(...vals) - 1);
  const max = Math.ceil(Math.max(...vals) + 1);
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={data} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 3" />
        <XAxis dataKey="date" tickFormatter={fmtDay} tick={axis} tickLine={false} axisLine={false} minTickGap={20} />
        <YAxis domain={[min, max]} tick={axis} tickLine={false} axisLine={false} width={44} />
        <Tooltip
          contentStyle={tooltipStyle}
          labelFormatter={(d) => format(parseISO(String(d)), "EEE, MMM d")}
          formatter={(v, name) => [`${Number(v).toFixed(1)} ${unit}`, name === "trend" ? "Trend" : "Weigh-in"]}
        />
        {target ? <ReferenceLine y={target} stroke="var(--success)" strokeDasharray="4 4" label={{ value: "Goal", fill: "var(--success)", fontSize: 11, position: "insideTopRight" }} /> : null}
        <Scatter dataKey="weight" fill={showTrend ? "var(--text-subtle)" : "var(--primary)"} />
        {showTrend && <Line type="monotone" dataKey="trend" stroke="var(--primary)" strokeWidth={2.5} dot={false} />}
      </ComposedChart>
    </ResponsiveContainer>
  );
}

export function SimpleLineChart({ data, unit, height = 160, color = "var(--primary)" }: { data: Array<{ date: string; value: number }>; unit: string; height?: number; color?: string }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={data} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 3" />
        <XAxis dataKey="date" tickFormatter={fmtDay} tick={axis} tickLine={false} axisLine={false} minTickGap={20} />
        <YAxis tick={axis} tickLine={false} axisLine={false} width={44} domain={["auto", "auto"]} />
        <Tooltip contentStyle={tooltipStyle} formatter={(v) => [`${Number(v).toFixed(1)} ${unit}`, ""]} labelFormatter={(d) => format(parseISO(String(d)), "MMM d, yyyy")} />
        <Line type="monotone" dataKey="value" stroke={color} strokeWidth={2.5} dot={{ r: 3 }} />
      </ComposedChart>
    </ResponsiveContainer>
  );
}

/** Health Score trend; days without a finalized score are gaps, never zero. */
export function ScoreChart({ data, height = 180 }: { data: Array<{ date: string; value: number | null }>; height?: number }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={data} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 3" />
        <XAxis dataKey="date" tickFormatter={fmtDay} tick={axis} tickLine={false} axisLine={false} minTickGap={20} />
        <YAxis domain={[0, 100]} tick={axis} tickLine={false} axisLine={false} width={32} />
        <Tooltip contentStyle={tooltipStyle} labelFormatter={(d) => format(parseISO(String(d)), "EEE, MMM d")} formatter={(v) => (v === null ? ["Not scored", ""] : [`${v}`, "Score"])} />
        <Line type="monotone" dataKey="value" stroke="var(--primary)" strokeWidth={2.5} dot={{ r: 3 }} connectNulls={false} />
      </ComposedChart>
    </ResponsiveContainer>
  );
}
