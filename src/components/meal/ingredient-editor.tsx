"use client";
import { useQuery } from "@tanstack/react-query";
import { Search, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import type { ReferenceFood } from "@/components/log/food-quantity";
import { OffCreditFor } from "@/components/ui/off-credit";
import { Button, Field, Input, Select, Spinner } from "@/components/ui/primitives";
import { api } from "@/lib/client/api";
import { useDebounced } from "@/lib/client/hooks";
import { fmt, fromPer100g, rescaleIngredient } from "@/lib/nutrition/calc";
import { NUTRIENT_KEYS, NUTRIENT_META, type Ingredient } from "@/lib/nutrition/types";
import { COMMON_UNITS, massToGrams } from "@/lib/nutrition/units";

/** Edit or create one ingredient. Quantity/unit changes scale nutrients proportionally. */
export function IngredientEditor({ initial, onSave, onDelete, isNew }: { initial: Ingredient; onSave: (i: Ingredient) => void; onDelete?: () => void; isNew?: boolean }) {
  const [ing, setIng] = useState<Ingredient>(initial);
  const [qty, setQty] = useState(String(Math.round(initial.quantity * 1000) / 1000));
  const [searching, setSearching] = useState(isNew ?? false);
  const [q, setQ] = useState(isNew ? "" : initial.name);
  const dq = useDebounced(q.trim(), 350);
  const results = useQuery({
    queryKey: ["food-search", dq],
    queryFn: () => api<{ results: ReferenceFood[] }>(`/api/foods/search?q=${encodeURIComponent(dq)}`),
    enabled: searching && dq.length >= 2,
    staleTime: 600_000,
  });

  const applyQty = (value: string, unit: string) => {
    setQty(value);
    const n = Number(value);
    if (!(n > 0)) return;
    if (isNew && ing.calories === null) {
      setIng({ ...ing, quantity: n, unit, grams: massToGrams(n, unit) ?? ing.grams });
      return;
    }
    const { ingredient, converted } = rescaleIngredient(ing, n, unit);
    if (!converted && unit !== ing.unit) toast("Units changed without converting — adjust nutrition values if needed.");
    setIng({ ...ingredient, source: ingredient.source });
  };

  const replaceWith = (food: ReferenceFood) => {
    const grams = ing.grams && ing.grams > 0 ? ing.grams : food.serving?.grams ?? 100;
    const n = fromPer100g(food.per100g, grams);
    setIng({
      ...ing,
      ...n,
      name: food.brand ? `${food.name} (${food.brand})` : food.name,
      quantity: grams,
      unit: "g",
      grams,
      source: food.source === "usda" ? "usda" : "product_db",
      external_id: food.id,
      ref_per_100g: food.per100g,
      confidence: "high",
      note: food.source === "usda" ? `USDA: ${food.name}` : null,
    });
    setQty(String(Math.round(grams)));
    setSearching(false);
  };

  const setNutrient = (k: (typeof NUTRIENT_KEYS)[number], v: string) => {
    const n = v === "" ? null : Number(v);
    if (n !== null && !(n >= 0)) return;
    // Manual nutrient edits make this ingredient user-entered; drop reference scaling.
    setIng({ ...ing, [k]: n, source: "user", ref_per_100g: null });
  };

  return (
    <div className="space-y-4">
      {searching ? (
        <div className="space-y-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-fg-subtle" />
            <Input autoFocus className="pl-11" placeholder="Search USDA foods" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          {results.isFetching && <Spinner />}
          <div className="max-h-64 divide-y divide-line overflow-y-auto rounded-2xl border border-line">
            {results.data?.results.map((r) => (
              <button key={r.id} onClick={() => replaceWith(r)} className="block w-full px-3 py-2.5 text-left text-sm hover:bg-muted">
                <div className="font-medium">{r.name}</div>
                <div className="text-xs text-fg-muted">
                  {r.brand ? `${r.brand} · ` : ""}
                  {fmt("calories", r.per100g.calories ?? null)} cal / 100 g
                </div>
              </button>
            ))}
            {results.data && !results.data.results.length && <p className="p-3 text-sm text-fg-muted">No matches.</p>}
          </div>
          <Button variant="ghost" className="w-full" onClick={() => setSearching(false)}>
            {isNew ? "Enter values manually instead" : "Cancel search"}
          </Button>
        </div>
      ) : (
        <>
          <Field label="Name" htmlFor="ing-name">
            <Input id="ing-name" value={ing.name} onChange={(e) => setIng({ ...ing, name: e.target.value })} maxLength={200} />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Quantity" htmlFor="ing-qty">
              <Input id="ing-qty" inputMode="decimal" value={qty} onChange={(e) => applyQty(e.target.value.replace(/[^\d.]/g, ""), ing.unit)} />
            </Field>
            <Field label="Unit" htmlFor="ing-unit">
              <Select id="ing-unit" value={COMMON_UNITS.includes(ing.unit) ? ing.unit : "__other"} onChange={(e) => e.target.value !== "__other" && applyQty(qty, e.target.value)}>
                {COMMON_UNITS.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
                {!COMMON_UNITS.includes(ing.unit) && <option value="__other">{ing.unit}</option>}
              </Select>
            </Field>
          </div>
          {ing.grams !== null && <p className="-mt-2 text-xs text-fg-subtle">≈ {Math.round(ing.grams)} g (estimated)</p>}
          <Field label="Preparation" htmlFor="ing-prep">
            <Input id="ing-prep" placeholder="e.g. grilled, fried in oil" value={ing.preparation ?? ""} onChange={(e) => setIng({ ...ing, preparation: e.target.value || null })} maxLength={120} />
          </Field>
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-[13px] font-medium text-fg-muted">Nutrition for this amount</span>
              <button className="text-[13px] font-semibold text-primary" onClick={() => setSearching(true)}>
                <Search className="mr-1 inline h-3.5 w-3.5" />
                Replace from database
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {NUTRIENT_KEYS.map((k) => (
                <Field key={k} label={`${NUTRIENT_META[k].label}${k === "calories" ? "" : ` (${NUTRIENT_META[k].unit})`}`} htmlFor={`n-${k}`}>
                  <Input
                    id={`n-${k}`}
                    className="h-10 px-3"
                    inputMode="decimal"
                    placeholder="?"
                    value={ing[k] === null ? "" : String(Math.round((ing[k] as number) * 10) / 10)}
                    onChange={(e) => setNutrient(k, e.target.value.replace(/[^\d.]/g, ""))}
                  />
                </Field>
              ))}
            </div>
            <p className="mt-1 text-[11px] text-fg-subtle">Leave blank for unknown. Unknown is never counted as zero.</p>
            <OffCreditFor ingredients={[ing]} className="mt-1 text-left" />
          </div>
          <Button
            className="w-full"
            disabled={!ing.name.trim() || !(Number(qty) > 0)}
            onClick={() => onSave({ ...ing, name: ing.name.trim(), quantity: Number(qty) })}
          >
            {isNew ? "Add ingredient" : "Save ingredient"}
          </Button>
          {onDelete && (
            <Button variant="ghost" className="w-full text-danger" onClick={onDelete}>
              <Trash2 className="h-4 w-4" /> Remove ingredient
            </Button>
          )}
        </>
      )}
    </div>
  );
}
