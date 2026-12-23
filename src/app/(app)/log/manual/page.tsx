"use client";
import { mealHref } from "@/lib/native/flag";
import { ChevronDown } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { HistoricalBanner, useLogContext } from "@/components/log/log-context";
import { Button, cn, Field, Input, PageHeader, Segmented, Textarea } from "@/components/ui/primitives";
import { api, errorMessage, haptic, newRequestId } from "@/lib/client/api";
import { postOrQueue } from "@/lib/client/outbox";
import { useRefreshNutrition } from "@/lib/client/hooks";
import { caloriesFromMacros } from "@/lib/nutrition/calc";
import { MEAL_TYPES, NUTRIENT_META, type FoodEntry, type MealType, type NutrientKey } from "@/lib/nutrition/types";

const ADVANCED: NutrientKey[] = ["fiber_g", "sugar_g", "sat_fat_g", "sodium_mg", "cholesterol_mg"];
const LABEL: Record<MealType, string> = { breakfast: "Breakfast", lunch: "Lunch", dinner: "Dinner", snack: "Snack" };

/** Manual entry — no AI call. The entered calorie value is authoritative. */
export default function ManualPage() {
  const router = useRouter();
  const { localDate } = useLogContext();
  const refresh = useRefreshNutrition();
  const rid = useRef(newRequestId());
  const [f, setF] = useState<Record<string, string>>({ name: "", calories: "", protein_g: "", carbs_g: "", fat_g: "", quantity: "1", unit: "serving", notes: "", date: localDate, time: "" });
  const [meal, setMeal] = useState<MealType | "auto">("auto");
  const [adv, setAdv] = useState(false);
  const [saving, setSaving] = useState(false);
  const set = (k: string, v: string) => setF((p) => ({ ...p, [k]: v }));
  const num = (k: string) => (f[k] === "" || f[k] === undefined ? null : Number(f[k]));

  const est = caloriesFromMacros(num("protein_g"), num("carbs_g"), num("fat_g"));

  const save = async () => {
    const cal = num("calories");
    if (!f.name.trim()) return toast.error("Give the food a name.");
    if (cal === null || !(cal >= 0) || cal > 20000) return toast.error("Enter calories (0–20,000).");
    const vals: Record<string, number | null> = {};
    for (const k of ["protein_g", "carbs_g", "fat_g", ...ADVANCED]) {
      const v = num(k);
      if (v !== null && (!(v >= 0) || v > 100000)) return toast.error(`${NUTRIENT_META[k as NutrientKey].label} must be a positive number.`);
      vals[k] = v;
    }
    const qty = Number(f.quantity);
    if (!(qty > 0)) return toast.error("Quantity must be greater than zero.");
    setSaving(true);
    try {
      const res = await postOrQueue<{ entry: FoodEntry }>(
        "/api/entries",
        {
          client_request_id: rid.current,
          name: f.name.trim(),
          local_date: f.date || localDate,
          time: f.time || undefined,
          meal_type: meal === "auto" ? undefined : meal,
          method: "manual",
          notes: f.notes.trim() || null,
          ingredients: [{ name: f.name.trim(), quantity: qty, unit: f.unit.trim() || "serving", grams: null, calories: cal, ...vals, source: "user" }],
        },
        { label: `${f.name.trim()}${cal !== null ? ` · ${Math.round(cal)} cal` : ""}` },
      );
      haptic("success");
      if (res.queued) {
        // Stay here: changing screens can fail without a connection.
        toast.success("Saved offline. It'll sync when you're back online");
        setF((x) => ({ ...x, name: "", calories: "", protein_g: "", carbs_g: "", fat_g: "", quantity: "1", notes: "" }));
        rid.current = newRequestId();
        setSaving(false);
        return;
      }
      refresh();
      router.replace(mealHref(res.data.entry.id, { isNew: true }));
    } catch (e) {
      toast.error(errorMessage(e));
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="Manual entry" back />
      <HistoricalBanner />
      <div className="space-y-4 px-4 pb-8">
        <Field label="Food or meal name" htmlFor="m-name">
          <Input id="m-name" autoFocus value={f.name} onChange={(e) => set("name", e.target.value)} maxLength={200} />
        </Field>
        <Field label="Calories" htmlFor="m-cal" hint={est !== null && f.calories === "" ? `≈ ${Math.round(est)} from macros (tap to use)` : undefined}>
          <Input id="m-cal" inputMode="decimal" value={f.calories} onChange={(e) => set("calories", e.target.value.replace(/[^\d.]/g, ""))} onFocus={() => f.calories === "" && est !== null && set("calories", String(Math.round(est)))} />
        </Field>
        <div className="grid grid-cols-3 gap-2">
          {(["protein_g", "carbs_g", "fat_g"] as const).map((k) => (
            <Field key={k} label={`${NUTRIENT_META[k].label} (g)`} htmlFor={`m-${k}`}>
              <Input id={`m-${k}`} inputMode="decimal" value={f[k]} onChange={(e) => set(k, e.target.value.replace(/[^\d.]/g, ""))} />
            </Field>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Quantity" htmlFor="m-q">
            <Input id="m-q" inputMode="decimal" value={f.quantity} onChange={(e) => set("quantity", e.target.value.replace(/[^\d.]/g, ""))} />
          </Field>
          <Field label="Unit" htmlFor="m-u">
            <Input id="m-u" value={f.unit} onChange={(e) => set("unit", e.target.value)} maxLength={40} />
          </Field>
        </div>
        <Segmented size="sm" value={meal} onChange={setMeal} options={[{ value: "auto", label: "Auto" }, ...MEAL_TYPES.map((m) => ({ value: m, label: LABEL[m] }))]} />

        <button type="button" onClick={() => setAdv((a) => !a)} className="flex w-full items-center justify-between rounded-2xl bg-muted px-4 py-3 text-sm font-semibold" aria-expanded={adv}>
          Advanced nutrition & details <ChevronDown className={cn("h-4 w-4 transition", adv && "rotate-180")} />
        </button>
        {adv && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              {ADVANCED.map((k) => (
                <Field key={k} label={`${NUTRIENT_META[k].label}${k === "calories" ? "" : ` (${NUTRIENT_META[k].unit})`}`} htmlFor={`m-${k}`}>
                  <Input id={`m-${k}`} inputMode="decimal" value={f[k] ?? ""} onChange={(e) => set(k, e.target.value.replace(/[^\d.]/g, ""))} />
                </Field>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Date" htmlFor="m-d">
                <Input id="m-d" type="date" value={f.date} onChange={(e) => set("date", e.target.value)} />
              </Field>
              <Field label="Time" htmlFor="m-t">
                <Input id="m-t" type="time" value={f.time} onChange={(e) => set("time", e.target.value)} />
              </Field>
            </div>
            <Field label="Notes" htmlFor="m-n">
              <Textarea id="m-n" rows={2} value={f.notes} onChange={(e) => set("notes", e.target.value)} maxLength={2000} />
            </Field>
          </div>
        )}
        <Button size="lg" className="w-full" onClick={save} loading={saving}>
          Log food
        </Button>
      </div>
    </div>
  );
}
