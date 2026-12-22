"use client";
import { mealHref } from "@/lib/native/flag";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { OffCredit } from "@/components/ui/off-credit";
import { Button, Card, Field, Input, Segmented, Tag } from "@/components/ui/primitives";
import { api, errorMessage, haptic, newRequestId } from "@/lib/client/api";
import { postOrQueue } from "@/lib/client/outbox";
import { useRefreshNutrition } from "@/lib/client/hooks";
import { fmt, fromPer100g } from "@/lib/nutrition/calc";
import type { FoodEntry, Ingredient, LogMethod, Nutrients } from "@/lib/nutrition/types";
import { G_PER_OZ } from "@/lib/nutrition/units";
import { useLogContext } from "./log-context";

export interface ReferenceFood {
  source: "usda" | "off";
  id: string;
  name: string;
  brand: string | null;
  dataType?: string | null;
  per100g: Partial<Nutrients>;
  serving: { quantity: number; unit: string; grams: number | null; text: string | null } | null;
}

/** Choose an amount of a reference food (servings, grams or ounces) and log it. No AI. */
export function FoodQuantityLogger({
  food,
  method,
  onCancel,
  onAdd,
  addLabel = "Add",
}: {
  food: ReferenceFood;
  method: LogMethod;
  onCancel?: () => void;
  /** When set, the chosen amount is handed back as an ingredient instead of being logged. */
  onAdd?: (ing: Ingredient) => void;
  addLabel?: string;
}) {
  const router = useRouter();
  const { localDate, units } = useLogContext();
  const refresh = useRefreshNutrition();
  const hasServing = Boolean(food.serving?.grams);
  const [mode, setMode] = useState<"serving" | "g" | "oz">(hasServing ? "serving" : units === "imperial" ? "oz" : "g");
  const [amount, setAmount] = useState(hasServing ? "1" : mode === "oz" ? "4" : "100");
  const [saving, setSaving] = useState(false);
  const rid = useRef(newRequestId());

  const n = Number(amount);
  const grams = !(n > 0) ? 0 : mode === "serving" ? n * (food.serving?.grams ?? 0) : mode === "oz" ? n * G_PER_OZ : n;
  const nutrients = useMemo(() => fromPer100g(food.per100g, grams), [food.per100g, grams]);

  const log = async () => {
    if (!(grams > 0)) return toast.error("Enter an amount.");
    const ing: Ingredient = {
      name: food.brand ? `${food.name} (${food.brand})` : food.name,
      quantity: n,
      unit: mode === "serving" ? (n === 1 ? "serving" : "servings") : mode,
      grams,
      ...nutrients,
      source: food.source === "usda" ? "usda" : "product_db",
      external_id: food.id,
      confidence: "high",
      ref_per_100g: food.per100g,
      note: food.serving?.text && mode === "serving" ? `Serving: ${food.serving.text}` : null,
    };
    if (onAdd) return onAdd(ing);
    setSaving(true);
    try {
      const res = await postOrQueue<{ entry: FoodEntry }>(
        "/api/entries",
        { client_request_id: rid.current, name: food.name, local_date: localDate, method, ingredients: [ing] },
        { label: `${food.name}${ing.calories !== null && ing.calories !== undefined ? ` · ${Math.round(ing.calories)} cal` : ""}` },
      );
      haptic("success");
      if (res.queued) {
        // Stay here: changing screens can fail without a connection.
        toast.success("Saved offline — it'll sync when you're back online");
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
    <Card className="space-y-4 p-4">
      <div>
        <div className="text-lg font-bold">{food.name}</div>
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-fg-muted">
          {food.brand && <span>{food.brand}</span>}
          <Tag>{food.source === "usda" ? "USDA reference" : "Open Food Facts"}</Tag>
          {food.serving?.text && <span>Serving: {food.serving.text}</span>}
        </div>
      </div>
      <Segmented
        size="sm"
        value={mode}
        onChange={(m) => {
          setMode(m);
          setAmount(m === "serving" ? "1" : m === "oz" ? "4" : "100");
        }}
        options={[...(hasServing ? [{ value: "serving" as const, label: "Servings" }] : []), { value: "g" as const, label: "Grams" }, { value: "oz" as const, label: "Ounces" }]}
      />
      <Field label={mode === "serving" ? "Servings" : mode === "g" ? "Grams" : "Ounces"} htmlFor="qty">
        <Input id="qty" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} />
      </Field>
      <div className="grid grid-cols-4 gap-2 text-center">
        <Stat label="Cal" value={fmt("calories", nutrients.calories)} />
        <Stat label="Protein" value={`${fmt("protein_g", nutrients.protein_g)}g`} color="text-protein" />
        <Stat label="Carbs" value={`${fmt("carbs_g", nutrients.carbs_g)}g`} color="text-carbs" />
        <Stat label="Fat" value={`${fmt("fat_g", nutrients.fat_g)}g`} color="text-fat" />
      </div>
      {mode !== "serving" && <p className="text-xs text-fg-subtle">≈ {Math.round(grams)} g. Values are per 100 g reference data, scaled to your amount.</p>}
      <div className="flex gap-2">
        {onCancel && (
          <Button variant="secondary" className="flex-1" onClick={onCancel}>
            Back
          </Button>
        )}
        <Button className="flex-1" onClick={log} loading={saving}>
          {onAdd ? addLabel : "Log food"}
        </Button>
      </div>
      {food.source === "off" && <OffCredit codes={[food.id]} />}
    </Card>
  );
}

function Stat({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div className="rounded-2xl bg-muted py-2">
      <div className={`text-base font-bold tabular ${color ?? ""}`}>{value}</div>
      <div className="text-[11px] text-fg-muted">{label}</div>
    </div>
  );
}
