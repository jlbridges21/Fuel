"use client";
import { Activity as ActivityIcon, ArrowLeftRight, ChevronDown, ChevronRight, Clock, Dumbbell, Footprints, Info } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Card, cn } from "@/components/ui/primitives";
import { ProgressBar, ProgressRing } from "@/components/ui/rings";
import { openSheet } from "@/components/health/sheet-bus";
import { BrandMark } from "@/components/home/brand-header";
import type { Adjustment } from "@/lib/activity/adjust";
import { fmt, type Totals } from "@/lib/nutrition/calc";
import type { DayTargets } from "@/lib/nutrition/goals";
import type { NutrientKey } from "@/lib/nutrition/types";

export function CalorieCard({ totals, target, adjustment, mode, onToggle }: { totals: Totals; target: number | null; adjustment: Adjustment | null; mode: "remaining" | "consumed"; onToggle?: () => void }) {
  const consumed = totals.calories ?? 0;
  const bonus = adjustment?.total ?? 0;
  const goal = target !== null ? target + bonus : null;
  const remaining = goal !== null ? goal - consumed : null;
  const over = remaining !== null && remaining < 0;
  // Strava's 7-day limit: this day's activity bonus is gone, so "over" can't be judged.
  const expired = Boolean(adjustment?.expired);
  const big = mode === "remaining" && remaining !== null ? Math.abs(remaining) : consumed;
  const label = mode === "remaining" && remaining !== null ? (over ? (expired ? "Over base goal · activity bonus expired" : "Calories over target") : "Calories remaining") : "Calories eaten";

  return (
    <Card
      role="button"
      tabIndex={0}
      aria-label={`${label}: ${Math.round(big)}. Tap to show ${mode === "remaining" ? "calories and macros eaten" : "what's remaining"}.`}
      data-testid="calorie-card"
      onClick={onToggle}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onToggle?.();
        }
      }}
      className="relative flex cursor-pointer select-none items-center gap-4 p-5 transition active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
    >
      <span className="absolute right-3 top-3 flex h-6 w-6 items-center justify-center rounded-full bg-muted text-fg-subtle" aria-hidden title="Tap to switch">
        <ArrowLeftRight className="h-3.5 w-3.5" />
      </span>
      <div key={mode} className="toggle-fade min-w-0 flex-1">
        <div className="font-display text-[52px] font-extrabold leading-none tabular" data-testid="calories-big">
          {Math.round(big).toLocaleString()}
        </div>
        <div className={cn("mt-1 text-[15px] font-medium", over && !expired && mode === "remaining" ? "text-warning" : "text-fg-muted")}>{label}</div>
        <div className="mt-2 text-[13px] text-fg-subtle tabular">
          {Math.round(consumed).toLocaleString()} {goal !== null ? `of ${Math.round(goal).toLocaleString()}` : ""} cal eaten
        </div>
        {bonus > 0 && adjustment && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              openSheet({ kind: "adjustment" });
            }}
            data-testid="activity-bonus"
            aria-label={`Activity bonus: ${bonus} calories added to your goal${adjustment.planned ? `, ${adjustment.planned} of them from planned workouts` : ""}`}
            className={cn(
              "mt-2 inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[15px] font-bold text-primary tabular dark:text-primary-bright",
              adjustment.actual > 0 ? "bg-primary-soft" : "border border-dashed border-primary/50 bg-primary-soft/40",
            )}
          >
            <ActivityIcon className="h-4 w-4" />+{(adjustment.actual > 0 ? adjustment.actual : bonus).toLocaleString()} kcal
            {adjustment.actual > 0 && adjustment.planned > 0 && (
              <span className="inline-flex items-center gap-0.5 text-[12px] font-semibold opacity-75">
                <Clock className="h-3 w-3" />+{adjustment.planned.toLocaleString()}
              </span>
            )}
            {adjustment.actual === 0 && <Clock className="h-3.5 w-3.5 opacity-75" />}
            <ChevronRight className="h-4 w-4 opacity-70" />
          </button>
        )}
        {expired && adjustment && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              openSheet({ kind: "adjustment" });
            }}
            data-testid="activity-expired"
            aria-label="Activity bonus expired. Tap for details."
            className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-muted px-3 py-1.5 text-[13px] font-semibold text-fg-muted"
          >
            <ActivityIcon className="h-4 w-4" /> Activity bonus expired
            <ChevronRight className="h-4 w-4 opacity-70" />
          </button>
        )}
        {adjustment?.fueling && (
          <div className="mt-2 flex flex-wrap gap-1.5" data-testid="fueling">
            {adjustment.fueling.reasons.map((r) => (
              <Link
                key={r}
                href="/profile/training"
                onClick={(e) => e.stopPropagation()}
                className="inline-flex items-center gap-1.5 rounded-full bg-orange-500/10 px-2.5 py-1 text-[12px] font-semibold text-orange-700 dark:text-orange-300"
              >
                {r.includes("protein") ? <Dumbbell className="h-3.5 w-3.5" /> : <Footprints className="h-3.5 w-3.5" />}
                {r}
              </Link>
            ))}
          </div>
        )}
        {totals.incomplete.includes("calories") && (
          <div className="mt-1 flex items-center gap-1 text-[11px] text-fg-subtle">
            <Info className="h-3 w-3" /> Some items have unknown calories
          </div>
        )}
      </div>
      <ProgressRing
        value={goal ? consumed / goal : 0}
        size={116}
        stroke={12}
        color={over && expired ? "var(--text-subtle)" : "var(--warning)"}
        gradient={over ? undefined : BRAND_RING}
        label={`${Math.round(consumed)} calories eaten`}
      >
        <BrandMark className={cn("h-12 w-12", over ? "text-fg-subtle" : "text-primary dark:text-primary-bright")} />
      </ProgressRing>
    </Card>
  );
}

/** The brand gradient (Scan Sky → Point Blue → Deep Blue) along the calorie ring. */
const BRAND_RING = ["#0a9bff", "#0066f5", "#0b2c96"];


const MACROS: Array<{ key: "protein_g" | "carbs_g" | "fat_g"; label: string; color: string }> = [
  { key: "protein_g", label: "Protein", color: "var(--protein)" },
  { key: "carbs_g", label: "Carbs", color: "var(--carbs)" },
  { key: "fat_g", label: "Fat", color: "var(--fat)" },
];

export function MacroCards({ totals, targets, mode }: { totals: Totals; targets: Pick<DayTargets, "protein_g" | "carbs_g" | "fat_g"> | null; mode: "remaining" | "consumed" }) {
  return (
    <div className="keep-columns grid grid-cols-3 gap-3">
      {MACROS.map((m) => {
        const eaten = totals[m.key] ?? 0;
        const goal = targets ? targets[m.key] : null;
        const left = goal !== null ? goal - eaten : null;
        const over = left !== null && left < 0;
        return (
          <Card key={m.key} className="relative flex flex-col items-center overflow-hidden p-3 pb-3.5" style={{ backgroundImage: `linear-gradient(180deg, color-mix(in srgb, ${m.color} 10%, transparent), transparent 70%)` }}>
            <span className="absolute inset-x-0 top-0 h-1" style={{ background: m.color }} aria-hidden />
            <ProgressRing value={goal ? eaten / goal : 0} size={66} stroke={7} color={m.color} label={`${m.label} ${Math.round(eaten)} grams`}>
              <span key={mode} className="toggle-fade font-display text-[15px] font-bold tabular">
                {Math.round(mode === "remaining" && left !== null ? Math.abs(left) : eaten)}g
              </span>
            </ProgressRing>
            <div className="mt-2 text-[13px] font-semibold">{m.label}</div>
            <div key={mode} className="toggle-fade text-[11px] text-fg-muted tabular">
              {mode === "remaining" && left !== null ? (over ? "over" : "left") : "eaten"}
            </div>
            <div className="text-center text-[11px] text-fg-subtle tabular">
              {Math.round(eaten)}
              {goal !== null ? ` / ${Math.round(goal)}g` : "g"}
            </div>
          </Card>
        );
      })}
    </div>
  );
}

const DETAILS: Array<{ key: NutrientKey; label: string; limitKey?: keyof DayTargets; isGoal?: boolean }> = [
  { key: "fiber_g", label: "Fiber", limitKey: "fiber_g", isGoal: true },
  { key: "sugar_g", label: "Sugar", limitKey: "sugar_max_g" },
  { key: "sat_fat_g", label: "Saturated fat", limitKey: "sat_fat_max_g" },
  { key: "sodium_mg", label: "Sodium", limitKey: "sodium_max_mg" },
  { key: "cholesterol_mg", label: "Cholesterol", limitKey: "cholesterol_max_mg" },
];

export function NutritionDetails({ totals, targets }: { totals: Totals; targets: DayTargets | null }) {
  const [open, setOpen] = useState(false);
  return (
    <Card>
      <button onClick={() => setOpen((o) => !o)} className="flex w-full items-center justify-between px-4 py-3.5" aria-expanded={open}>
        <span className="text-[15px] font-semibold">Nutrition details</span>
        <ChevronDown className={cn("h-5 w-5 text-fg-subtle transition", open && "rotate-180")} />
      </button>
      {open && (
        <div className="space-y-3 border-t border-line px-4 py-3">
          {DETAILS.map((d) => {
            const v = totals[d.key];
            const limit = d.limitKey && targets ? (targets[d.limitKey] as number | null) : null;
            const incomplete = totals.incomplete.includes(d.key);
            return (
              <div key={d.key}>
                <div className="flex items-baseline justify-between text-sm">
                  <span className="text-fg-muted">{d.label}</span>
                  <span className="font-semibold tabular">
                    {fmt(d.key, v, true)}
                    {limit ? <span className="font-normal text-fg-subtle"> / {fmt(d.key, limit, true)}{d.isGoal ? "" : " max"}</span> : null}
                    {incomplete && v !== null && <span className="ml-1 text-[11px] font-normal text-fg-subtle">(partial)</span>}
                  </span>
                </div>
                {limit ? <ProgressBar className="mt-1.5" height={5} value={(v ?? 0) / Number(limit)} color={d.key === "fiber_g" ? "var(--fiber)" : (v ?? 0) > Number(limit) ? "var(--warning)" : "var(--text-subtle)"} /> : null}
              </div>
            );
          })}
          <p className="pt-1 text-[11px] text-fg-subtle">“Partial” means some logged items didn&apos;t include this nutrient. Totals count known values only.</p>
        </div>
      )}
    </Card>
  );
}
