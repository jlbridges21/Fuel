"use client";
import { Activity, Bike, CheckCircle2, ChevronRight, CircleDashed, Dumbbell, Flag, Footprints, Gauge, Leaf, Moon, PauseCircle, PersonStanding, Route, SkipForward, Target, Trophy, XCircle, Zap } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/components/ui/primitives";
import type { RunWorkout } from "@/lib/client/run";
import { hrRangeFor, rpeText, ZONE_FEEL, type HrZones } from "@/lib/run/intensity";
import { ZONE_LABEL, type Zone, type ZonePaces } from "@/lib/run/performance";
import { formatDistance, formatDuration, formatMinutes, formatPaceRange, formatRepDistance, formatSpeedRange, type Units } from "@/lib/run/units";
import { categoryOf, mainZone, typeLabel, type Category, type Segment, type Step } from "@/lib/run/workout-model";

export const CATEGORY: Record<Category, { label: string; color: string; bg: string; icon: typeof Footprints }> = {
  easy: { label: "Easy", color: "text-wk-easy", bg: "bg-wk-easy", icon: Footprints },
  recovery: { label: "Recovery", color: "text-wk-recovery", bg: "bg-wk-recovery", icon: Leaf },
  long: { label: "Long", color: "text-wk-long", bg: "bg-wk-long", icon: Route },
  tempo: { label: "Tempo", color: "text-wk-tempo", bg: "bg-wk-tempo", icon: Gauge },
  intervals: { label: "Intervals", color: "text-wk-intervals", bg: "bg-wk-intervals", icon: Zap },
  race_pace: { label: "Race pace", color: "text-wk-race-pace", bg: "bg-wk-race-pace", icon: Target },
  strength: { label: "Strength", color: "text-wk-strength", bg: "bg-wk-strength", icon: Dumbbell },
  mobility: { label: "Mobility", color: "text-wk-mobility", bg: "bg-wk-mobility", icon: PersonStanding },
  rest: { label: "Rest", color: "text-wk-rest", bg: "bg-wk-rest", icon: Moon },
  race: { label: "Race", color: "text-wk-race", bg: "bg-wk-race", icon: Trophy },
  cross: { label: "Cross-training", color: "text-wk-cross", bg: "bg-wk-cross", icon: Bike },
};

export function catOf(type: string): (typeof CATEGORY)[Category] {
  if (type === "rest") return CATEGORY.rest;
  return CATEGORY[categoryOf(type)] ?? CATEGORY.easy;
}

export function WorkoutIcon({ type, className, size = "md" }: { type: string; className?: string; size?: "sm" | "md" | "lg" }) {
  const c = catOf(type);
  const Icon = c.icon;
  const box = size === "sm" ? "h-8 w-8 rounded-xl" : size === "lg" ? "h-14 w-14 rounded-2xl" : "h-10 w-10 rounded-2xl";
  const ic = size === "sm" ? "h-4 w-4" : size === "lg" ? "h-7 w-7" : "h-5 w-5";
  return (
    <span className={cn("relative flex shrink-0 items-center justify-center", box, c.color, className)} aria-hidden>
      <span className={cn("absolute inset-0 opacity-15", box, c.bg)} />
      <Icon className={cn("relative", ic)} strokeWidth={2.2} />
    </span>
  );
}

export function TypeBadge({ type, className }: { type: string; className?: string }) {
  const c = catOf(type);
  const Icon = c.icon;
  return (
    <span className={cn("relative inline-flex items-center gap-1 overflow-hidden rounded-full px-2 py-0.5 text-[11px] font-semibold", c.color, className)}>
      <span className={cn("absolute inset-0 opacity-15", c.bg)} aria-hidden />
      <Icon className="relative h-3 w-3" aria-hidden />
      <span className="relative">{typeLabel(type)}</span>
    </span>
  );
}

const STATUS: Record<string, { label: string; icon: typeof CheckCircle2; cls: string }> = {
  completed: { label: "Done", icon: CheckCircle2, cls: "text-success" },
  partial: { label: "Partial", icon: CircleDashed, cls: "text-warning" },
  skipped: { label: "Skipped", icon: SkipForward, cls: "text-fg-subtle" },
  missed: { label: "Missed", icon: XCircle, cls: "text-fg-subtle" },
  cancelled: { label: "Removed", icon: XCircle, cls: "text-fg-subtle" },
  suspended: { label: "Paused", icon: PauseCircle, cls: "text-warning" },
};

export function StatusChip({ status, suspended }: { status: string; suspended?: boolean }) {
  const s = suspended && status === "scheduled" ? STATUS.suspended : STATUS[status];
  if (!s) return null;
  const Icon = s.icon;
  return (
    <span className={cn("inline-flex items-center gap-1 text-xs font-semibold", s.cls)}>
      <Icon className="h-3.5 w-3.5" aria-hidden />
      {s.label}
    </span>
  );
}

export function workoutSummary(w: Pick<RunWorkout, "kind" | "planned_distance_km" | "planned_duration_min" | "distance_estimated_km">, units: Units): string {
  if (w.kind === "strength" || w.kind === "mobility") return w.planned_duration_min ? formatMinutes(w.planned_duration_min) : "";
  const parts: string[] = [];
  if (w.planned_distance_km) parts.push(`${w.distance_estimated_km > 0.3 ? "≈ " : ""}${formatDistance(w.planned_distance_km, units)}`);
  if (w.planned_duration_min) parts.push(`~${formatMinutes(w.planned_duration_min)}`);
  return parts.join(" · ");
}

export function headlineTarget(w: Pick<RunWorkout, "kind" | "structure" | "type" | "targets">, units: Units): string | null {
  if (w.kind !== "run" && w.kind !== "race") return null;
  const zones = "zones" in w.targets ? w.targets.zones : {};
  const z = mainZone(w.structure, w.type);
  const r = zones[z];
  if (!r) return null;
  return `${formatPaceRange(r, units)}`;
}

export function WorkoutRow({ w, units, href, right, showDate }: { w: RunWorkout; units: Units; href?: string; right?: ReactNode; showDate?: boolean }) {
  const inner = (
    <>
      <WorkoutIcon type={w.type} />
      <span className="min-w-0 flex-1">
        {showDate && <span className="block text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">{new Date(w.scheduled_date + "T12:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}</span>}
        <span className={cn("block truncate text-[15px] font-semibold", (w.status === "cancelled" || w.status === "skipped") && "text-fg-subtle line-through")}>{w.title}</span>
        <span className="block truncate text-xs text-fg-muted">{workoutSummary(w, units) || typeLabel(w.type)}</span>
      </span>
      {right ?? <StatusChip status={w.status} suspended={w.suspended} />}
      {href && <ChevronRight className="h-4 w-4 shrink-0 text-fg-subtle" aria-hidden />}
    </>
  );
  const cls = "flex w-full items-center gap-3 px-4 py-3 text-left transition active:bg-muted";
  return href ? (
    <Link href={href} className={cls}>
      {inner}
    </Link>
  ) : (
    <div className={cls}>{inner}</div>
  );
}

// ---------------------------------------------------------------------------------------- structure

export type Method = "pace" | "hr" | "effort" | "combined";

function stepAmount(s: Step, units: Units): string {
  if (s.distance_m) {
    const rep = s.kind === "work" || s.kind === "recovery";
    return rep && (s.distance_m < 1600 || (units === "metric" && s.distance_m < 2000)) ? formatRepDistance(s.distance_m, units) : formatDistance(s.distance_m / 1000, units, 2).replace(/\.?0+ (mi|km)$/, " $1");
  }
  if (s.duration_s) return s.duration_s >= 120 && s.duration_s % 60 === 0 ? `${s.duration_s / 60} min` : formatDuration(s.duration_s).replace(/^0:/, "") + (s.duration_s < 60 ? " s" : "");
  return "";
}

const KIND_LABEL: Record<string, string> = { warmup: "Warm-up", cooldown: "Cool-down", work: "Run", recovery: "Recover", run: "Run", walk: "Walk" };

export function TargetText({ zone, paces, hr, method, units, treadmill }: { zone: Zone; paces: ZonePaces; hr: HrZones | null; method: Method; units: Units; treadmill: boolean }) {
  const r = paces[zone];
  const h = hrRangeFor(zone, hr);
  const paceTxt = zone === "hill" ? "By effort uphill" : r ? (treadmill ? formatSpeedRange(r, units) : formatPaceRange(r, units)) : null;
  const effortTxt = `Effort ${rpeText(zone)}`;
  const hrTxt = h ? `HR ${h.low}–${h.high} (${h.label})` : null;
  const primary = method === "hr" && hrTxt ? hrTxt : method === "effort" ? effortTxt : (paceTxt ?? effortTxt);
  const secondary = [method !== "effort" ? effortTxt : paceTxt, method !== "hr" ? hrTxt : paceTxt].filter((x) => x && x !== primary);
  return (
    <span className="block">
      <span className="block text-sm font-semibold tabular">{primary}</span>
      {secondary.length > 0 && <span className="block text-xs text-fg-muted tabular">{secondary.join(" · ")}</span>}
    </span>
  );
}

function StepRow({ s, paces, hr, method, units, treadmill, indent }: { s: Step; paces: ZonePaces; hr: HrZones | null; method: Method; units: Units; treadmill: boolean; indent?: boolean }) {
  const hard = s.kind === "work";
  return (
    <div className={cn("flex items-start gap-3 py-2.5", indent && "pl-3")}>
      <span className={cn("mt-1 h-8 w-1.5 shrink-0 rounded-full", hard ? "bg-primary" : s.zone === "walk" || s.kind === "recovery" ? "bg-line" : "bg-wk-easy/60")} aria-hidden />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <span className="text-[15px] font-semibold tabular">{stepAmount(s, units)}</span>
          <span className="text-sm text-fg-muted">{s.label ?? KIND_LABEL[s.kind]} · {ZONE_LABEL[s.zone]}</span>
        </div>
        {s.note && <p className="text-xs text-fg-subtle">{s.note}</p>}
      </div>
      <div className="max-w-[48%] text-right">{s.zone === "walk" ? <span className="text-sm text-fg-muted">Walk</span> : <TargetText zone={s.zone} paces={paces} hr={hr} method={method} units={units} treadmill={treadmill} />}</div>
    </div>
  );
}

/** Warm-up / main set / cool-down with repeats shown as nested blocks. */
export function StructureView({ structure, paces, hr, method, units, treadmill }: { structure: Segment[]; paces: ZonePaces; hr: HrZones | null; method: Method; units: Units; treadmill: boolean }) {
  return (
    <div className="divide-y divide-line">
      {structure.map((seg, i) =>
        seg.kind === "repeat" ? (
          <div key={i} className="py-2">
            <div className="mb-1 flex items-center gap-2">
              <span className="rounded-full bg-primary-soft px-2.5 py-0.5 text-xs font-bold text-primary dark:text-primary-bright">{seg.times} ×</span>
              <span className="text-sm font-semibold">{seg.label ?? "Repeat"}</span>
            </div>
            <div className="ml-2 border-l-2 border-dashed border-primary/30">
              {seg.steps.map((s, j) => (
                <StepRow key={j} s={s} paces={paces} hr={hr} method={method} units={units} treadmill={treadmill} indent />
              ))}
            </div>
          </div>
        ) : (
          <StepRow key={i} s={seg} paces={paces} hr={hr} method={method} units={units} treadmill={treadmill} />
        ),
      )}
    </div>
  );
}

/** Compact proportional timeline bar for a workout. */
export function StructureBar({ structure, className }: { structure: Segment[]; className?: string }) {
  const flat: Step[] = structure.flatMap((s) => (s.kind === "repeat" ? Array.from({ length: s.times }, () => s.steps).flat() : [s]));
  const size = (s: Step) => (s.distance_m ? s.distance_m / 1000 : (s.duration_s ?? 60) / 360);
  const total = flat.reduce((a, s) => a + size(s), 0) || 1;
  return (
    <div className={cn("flex h-2.5 w-full gap-px overflow-hidden rounded-full bg-muted", className)} aria-hidden>
      {flat.map((s, i) => (
        <span key={i} style={{ width: `${(size(s) / total) * 100}%` }} className={cn("h-full min-w-[2px]", s.kind === "work" ? "bg-primary" : s.zone === "walk" || s.kind === "recovery" ? "bg-fg-subtle/30" : "bg-wk-easy/70")} />
      ))}
    </div>
  );
}

export function ZoneFeel({ zone }: { zone: Zone }) {
  return <span>{ZONE_FEEL[zone]}</span>;
}

export function RunEmpty({ icon = Activity, title, body, action }: { icon?: typeof Activity; title: string; body?: ReactNode; action?: ReactNode }) {
  const Icon = icon;
  return (
    <div className="flex flex-col items-center px-6 py-10 text-center">
      <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary-soft text-primary dark:text-primary-bright">
        <Icon className="h-7 w-7" />
      </div>
      <h3 className="text-base font-semibold">{title}</h3>
      {body && <div className="mt-1 max-w-xs text-sm text-fg-muted">{body}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export { Flag };

export function phaseLabel(p: string) {
  return ({ base: "Base phase", build: "Build phase", specific: "Race-specific phase", peak: "Peak phase", taper: "Taper", race: "Race week", recovery: "Recovery phase", maintain: "Maintenance" } as Record<string, string>)[p] ?? p;
}

