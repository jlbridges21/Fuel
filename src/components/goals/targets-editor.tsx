"use client";
import { ShieldAlert } from "lucide-react";
import { Button, Field, Input } from "@/components/ui/primitives";
import { macroPercents } from "@/lib/nutrition/targets";
import { flOzToMl, mlToFlOz } from "@/lib/nutrition/units";

export interface TargetValues {
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number | null;
  water_ml: number | null;
}

function num(v: string): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

/** Editable daily targets with live macro/calorie consistency feedback. */
export function TargetsEditor({
  value,
  onChange,
  units,
  onRecalcMacros,
  floor,
}: {
  value: TargetValues;
  onChange: (v: TargetValues) => void;
  units: "imperial" | "metric";
  onRecalcMacros?: () => void;
  /** Lowest calories Point & Eat recommends for this person; below it a warning shows (saving is still allowed). */
  floor?: number | null;
}) {
  const pct = macroPercents(value.calories, value.protein_g, value.carbs_g, value.fat_g);
  const waterDisplay = value.water_ml === null ? "" : String(Math.round(units === "imperial" ? mlToFlOz(value.water_ml) : value.water_ml));
  return (
    <div className="space-y-3">
      <Field label="Daily calories" htmlFor="t-cal">
        <Input id="t-cal" inputMode="numeric" value={value.calories || ""} onChange={(e) => onChange({ ...value, calories: num(e.target.value) })} />
      </Field>
      <CalorieFloorWarning calories={value.calories} floor={floor} onUseFloor={(f) => onChange({ ...value, calories: f })} />
      <div className="grid grid-cols-3 gap-2">
        <Field label="Protein (g)" htmlFor="t-p">
          <Input id="t-p" inputMode="numeric" value={value.protein_g || ""} onChange={(e) => onChange({ ...value, protein_g: num(e.target.value) })} />
        </Field>
        <Field label="Carbs (g)" htmlFor="t-c">
          <Input id="t-c" inputMode="numeric" value={value.carbs_g || ""} onChange={(e) => onChange({ ...value, carbs_g: num(e.target.value) })} />
        </Field>
        <Field label="Fat (g)" htmlFor="t-f">
          <Input id="t-f" inputMode="numeric" value={value.fat_g || ""} onChange={(e) => onChange({ ...value, fat_g: num(e.target.value) })} />
        </Field>
      </div>
      <div className="rounded-2xl bg-muted px-3 py-2 text-xs text-fg-muted">
        Macros ≈ {pct.macroCalories.toLocaleString()} cal ({pct.protein}% P · {pct.carbs}% C · {pct.fat}% F)
        {Math.abs(pct.diff) > 50 && (
          <span className="block text-warning">
            {pct.diff > 0 ? `${pct.diff} cal above` : `${-pct.diff} cal below`} your calorie target.
            {onRecalcMacros && (
              <button type="button" onClick={onRecalcMacros} className="ml-1 font-semibold text-primary underline">
                Fit macros to calories
              </button>
            )}
          </span>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Fiber (g)" htmlFor="t-fib">
          <Input id="t-fib" inputMode="numeric" value={value.fiber_g ?? ""} onChange={(e) => onChange({ ...value, fiber_g: e.target.value === "" ? null : num(e.target.value) })} />
        </Field>
        <Field label={`Water (${units === "imperial" ? "fl oz" : "ml"})`} htmlFor="t-w">
          <Input
            id="t-w"
            inputMode="numeric"
            value={waterDisplay}
            onChange={(e) => onChange({ ...value, water_ml: e.target.value === "" ? null : units === "imperial" ? flOzToMl(num(e.target.value)) : num(e.target.value) })}
          />
        </Field>
      </div>
    </div>
  );
}

export function fitMacros(v: TargetValues): TargetValues {
  // Keep protein, split the remainder 55/45 carbs/fat by calories.
  const rest = Math.max(0, v.calories - v.protein_g * 4);
  return { ...v, carbs_g: Math.round((rest * 0.55) / 4), fat_g: Math.round((rest * 0.45) / 9) };
}

export function SaveBar({ onSave, loading, label = "Save" }: { onSave: () => void; loading?: boolean; label?: string }) {
  return (
    <div className="pb-safe sticky bottom-0 -mx-4 mt-4 bg-gradient-to-t from-bg via-bg to-transparent px-4 pt-4">
      <Button size="lg" className="w-full" onClick={onSave} loading={loading}>
        {label}
      </Button>
    </div>
  );
}

/** Calm, simple warning when a calorie target is below the person's safe minimum. */
export function CalorieFloorWarning({ calories, floor, onUseFloor }: { calories: number; floor?: number | null; onUseFloor?: (floor: number) => void }) {
  if (!floor || !calories || calories >= floor) return null;
  return (
    <div role="alert" data-testid="calorie-floor-warning" className="flex gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3.5">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400">
        <ShieldAlert className="h-5 w-5" />
      </span>
      <div className="min-w-0 flex-1 text-sm">
        <div className="font-semibold">Below your safe minimum</div>
        <p className="mt-0.5 text-fg-muted">
          Point & Eat recommends at least {floor.toLocaleString("en-US")} cal a day for you. Eating less makes it hard to get enough protein and nutrients, and often slows progress.
        </p>
        {onUseFloor && (
          <button type="button" onClick={() => onUseFloor(floor)} className="mt-2 rounded-full bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-700 dark:text-amber-300">
            Use {floor.toLocaleString("en-US")} cal
          </button>
        )}
      </div>
    </div>
  );
}

