"use client";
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
}: {
  value: TargetValues;
  onChange: (v: TargetValues) => void;
  units: "imperial" | "metric";
  onRecalcMacros?: () => void;
}) {
  const pct = macroPercents(value.calories, value.protein_g, value.carbs_g, value.fat_g);
  const waterDisplay = value.water_ml === null ? "" : String(Math.round(units === "imperial" ? mlToFlOz(value.water_ml) : value.water_ml));
  return (
    <div className="space-y-3">
      <Field label="Daily calories" htmlFor="t-cal">
        <Input id="t-cal" inputMode="numeric" value={value.calories || ""} onChange={(e) => onChange({ ...value, calories: num(e.target.value) })} />
      </Field>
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
