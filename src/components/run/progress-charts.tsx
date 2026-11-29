"use client";
import { format, parseISO } from "date-fns";
import { Bar, BarChart, CartesianGrid, Cell, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

/**
 * Fuel Run progress charts (recharts). Every value passed in is already in the
 * user's units; callers supply formatters. Load lazily with next/dynamic.
 */

const axis = { fontSize: 11, fill: "var(--text-subtle)" };
const tooltipStyle = { background: "var(--bg-elevated)", border: "1px solid var(--border)", borderRadius: 12, fontSize: 12, color: "var(--text)" };
const fmtDay = (d: string) => format(parseISO(d), "M/d");

export interface WeekBar {
  week: string;
  completed: number | null;
  planned: number | null;
  /** full-height hatched column for weeks with no data at all */
  noData: number | null;
}

/** Planned (dashed outline) vs completed (solid) weekly distance. Tap a column to select it. */
export function WeeklyMileageChart({ data, unit, selected, onSelect, height = 220 }: { data: WeekBar[]; unit: string; selected: number | null; onSelect: (i: number) => void; height?: number }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart
        data={data}
        margin={{ top: 8, right: 4, left: 0, bottom: 0 }}
        barGap={2}
        onClick={(s) => {
          const i = Number(s?.activeTooltipIndex);
          if (Number.isFinite(i) && i >= 0) onSelect(i);
        }}
      >
        <defs>
          <pattern id="run-nodata-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="6" height="6" fill="var(--card-muted)" />
            <line x1="0" y1="0" x2="0" y2="6" stroke="var(--border)" strokeWidth="3" />
          </pattern>
        </defs>
        <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 3" />
        <XAxis dataKey="week" tickFormatter={fmtDay} tick={axis} tickLine={false} axisLine={false} minTickGap={14} />
        <YAxis tick={axis} tickLine={false} axisLine={false} width={36} allowDecimals={false} />
        <Tooltip
          contentStyle={tooltipStyle}
          cursor={{ fill: "var(--card-muted)" }}
          labelFormatter={(d) => `Week of ${format(parseISO(String(d)), "MMM d")}`}
          formatter={(v, name) => {
            if (name === "noData") return ["No data", ""];
            return [v === null || v === undefined ? "—" : `${Number(v).toFixed(1)} ${unit}`, name === "planned" ? "Planned" : "Completed"];
          }}
        />
        <Bar dataKey="noData" fill="url(#run-nodata-hatch)" radius={[6, 6, 0, 0]} maxBarSize={36} isAnimationActive={false} />
        <Bar dataKey="planned" fill="transparent" stroke="var(--primary)" strokeOpacity={0.7} strokeDasharray="3 2" strokeWidth={1.5} radius={[5, 5, 0, 0]} maxBarSize={16} />
        <Bar dataKey="completed" fill="var(--primary)" radius={[5, 5, 0, 0]} maxBarSize={16}>
          {data.map((d, i) => (
            <Cell key={d.week} fillOpacity={selected === null || selected === i ? 1 : 0.45} />
          ))}
        </Bar>
      </ComposedChart>
    </ResponsiveContainer>
  );
}

export function MonthlyChart({ data, unit, height = 180 }: { data: Array<{ month: string; value: number }>; unit: string; height?: number }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 3" />
        <XAxis dataKey="month" tickFormatter={(m) => format(parseISO(`${m}-01`), "MMM")} tick={axis} tickLine={false} axisLine={false} minTickGap={8} />
        <YAxis tick={axis} tickLine={false} axisLine={false} width={36} allowDecimals={false} />
        <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "var(--card-muted)" }} labelFormatter={(m) => format(parseISO(`${m}-01`), "MMMM yyyy")} formatter={(v) => [`${Number(v).toFixed(1)} ${unit}`, "Distance"]} />
        <Bar dataKey="value" fill="var(--primary)" radius={[5, 5, 0, 0]} maxBarSize={28} />
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Dated line. `reversed` puts smaller values on top (faster paces). */
export function TrendLine({ data, format: fmt, reversed, height = 180, color = "var(--primary)" }: { data: Array<{ date: string; value: number }>; format: (v: number) => string; reversed?: boolean; height?: number; color?: string }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 3" />
        <XAxis dataKey="date" tickFormatter={fmtDay} tick={axis} tickLine={false} axisLine={false} minTickGap={20} />
        <YAxis tick={axis} tickLine={false} axisLine={false} width={44} domain={["auto", "auto"]} reversed={reversed} tickFormatter={(v) => fmt(Number(v))} />
        <Tooltip contentStyle={tooltipStyle} formatter={(v) => [fmt(Number(v)), ""]} labelFormatter={(d) => format(parseISO(String(d)), "EEE, MMM d, yyyy")} />
        <Line type="monotone" dataKey="value" stroke={color} strokeWidth={2.5} dot={{ r: 3 }} activeDot={{ r: 5 }} />
      </ComposedChart>
    </ResponsiveContainer>
  );
}
