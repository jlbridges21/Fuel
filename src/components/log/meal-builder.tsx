"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Plus, ScanLine, Search, Star, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { BarcodeScanner } from "@/components/log/barcode-scanner";
import { FoodQuantityLogger, type ReferenceFood } from "@/components/log/food-quantity";
import { OffCreditFor } from "@/components/ui/off-credit";
import { Button, Card, Field, Input, Segmented, Skeleton, Spinner } from "@/components/ui/primitives";
import { api, errorMessage, haptic } from "@/lib/client/api";
import { fmt, sumNutrients } from "@/lib/nutrition/calc";
import type { Ingredient } from "@/lib/nutrition/types";

export interface FavoriteFood {
  id: string;
  name: string;
  description: string | null;
  kind: string;
  ingredients: Ingredient[];
  is_quick_log: boolean;
  use_count: number;
}

/** A favorite is a "meal" when it combines several items (or was saved as one). */
export const isMeal = (f: FavoriteFood) => f.kind === "meal" || f.kind === "recipe" || f.ingredients.length > 1;

type Source = "saved" | "search" | "barcode";

/**
 * Build or edit a saved meal (e.g. a protein shake) from saved foods, the
 * food database, or a barcode. Several items can be added in a row without
 * leaving the sheet.
 */
export function MealBuilder({ initial, onDone }: { initial?: FavoriteFood | null; onDone: (saved: FavoriteFood | null) => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState(initial?.name ?? "");
  const [items, setItems] = useState<Ingredient[]>(initial?.ingredients ?? []);
  const [source, setSource] = useState<Source>("saved");
  const [busy, setBusy] = useState(false);
  const total = sumNutrients(items);

  const add = (ings: Ingredient[]) => {
    setItems((cur) => [...cur, ...ings.map((i) => ({ ...i }))].slice(0, 40));
    haptic("light");
  };

  const save = async () => {
    if (!name.trim() || !items.length) return;
    setBusy(true);
    try {
      const json = { name: name.trim(), ingredients: items };
      const res = initial
        ? await api<{ favorite: FavoriteFood }>(`/api/favorites/${initial.id}`, { method: "PATCH", json })
        : await api<{ favorite: FavoriteFood }>("/api/favorites", { method: "POST", json: { ...json, kind: "meal" } });
      qc.invalidateQueries({ queryKey: ["favorites"] });
      haptic("success");
      toast.success(initial ? "Meal updated" : `Saved “${res.favorite.name}” to My meals`);
      onDone(res.favorite);
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setBusy(false);
  };

  return (
    <div className="space-y-4">
      <Field label="Meal name" htmlFor="meal-name">
        <Input id="meal-name" placeholder="e.g. Cherry medley protein shake" value={name} onChange={(e) => setName(e.target.value)} maxLength={200} />
      </Field>

      <div>
        <div className="mb-1.5 flex items-center justify-between px-1 text-sm">
          <span className="font-semibold">Items ({items.length})</span>
          {items.length > 0 && (
            <span className="text-fg-muted tabular" data-testid="builder-total">
              {fmt("calories", total.calories)} cal · {fmt("protein_g", total.protein_g)}g P
            </span>
          )}
        </div>
        {items.length ? (
          <Card className="divide-y divide-line overflow-hidden">
            {items.map((i, idx) => (
              <div key={idx} className="flex items-center gap-2 px-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{i.name}</div>
                  <div className="text-xs text-fg-muted tabular">
                    {Math.round(i.quantity * 100) / 100} {i.unit} · {fmt("calories", i.calories)} cal
                  </div>
                </div>
                <button onClick={() => setItems((cur) => cur.filter((_, j) => j !== idx))} className="rounded-full p-2 text-fg-subtle hover:bg-muted" aria-label={`Remove ${i.name}`}>
                  <X className="h-4 w-4" />
                </button>
              </div>
            ))}
          </Card>
        ) : (
          <p className="rounded-2xl bg-muted px-4 py-3 text-sm text-fg-muted">Add the foods that go into this meal below. Tap as many as you need.</p>
        )}
        <OffCreditFor ingredients={items} className="mt-1.5" />
      </div>

      <div className="space-y-3">
        <Segmented
          size="sm"
          value={source}
          onChange={setSource}
          options={[
            { value: "saved", label: <span className="flex items-center justify-center gap-1"><Star className="h-3.5 w-3.5" /> Saved</span> },
            { value: "search", label: <span className="flex items-center justify-center gap-1"><Search className="h-3.5 w-3.5" /> Search</span> },
            { value: "barcode", label: <span className="flex items-center justify-center gap-1"><ScanLine className="h-3.5 w-3.5" /> Barcode</span> },
          ]}
        />
        {source === "saved" && <SavedPicker excludeId={initial?.id} onAdd={add} />}
        {source === "search" && <SearchPicker onAdd={(i) => add([i])} />}
        {source === "barcode" && <BarcodePicker onAdd={(i) => add([i])} />}
      </div>

      <div className="sticky bottom-0 -mx-1 bg-bg px-1 pb-1 pt-2">
        <Button size="lg" className="w-full" onClick={save} loading={busy} disabled={!name.trim() || !items.length}>
          {initial ? "Save changes" : "Save meal"}
        </Button>
      </div>
    </div>
  );
}

function SavedPicker({ excludeId, onAdd }: { excludeId?: string; onAdd: (ings: Ingredient[]) => void }) {
  const favs = useQuery({ queryKey: ["favorites"], queryFn: () => api<{ favorites: FavoriteFood[] }>("/api/favorites") });
  const [q, setQ] = useState("");
  const [added, setAdded] = useState<Record<string, number>>({});
  if (favs.isLoading) return <Skeleton className="h-32" />;
  const list = (favs.data?.favorites ?? []).filter((f) => f.id !== excludeId && f.name.toLowerCase().includes(q.toLowerCase()));
  if (!favs.data?.favorites.length) return <p className="px-1 text-sm text-fg-muted">No saved foods yet. Use Search or Barcode, or star a logged food to save it.</p>;
  return (
    <div className="space-y-2">
      {(favs.data?.favorites.length ?? 0) > 6 && <Input placeholder="Search saved foods" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search saved foods" />}
      <div className="max-h-72 space-y-1.5 overflow-y-auto">
        {list.map((f) => {
          const t = sumNutrients(f.ingredients);
          const n = added[f.id] ?? 0;
          return (
            <button
              key={f.id}
              onClick={() => (onAdd(f.ingredients), setAdded((a) => ({ ...a, [f.id]: n + 1 })))}
              className="flex w-full items-center gap-2 rounded-2xl border border-line px-3 py-2.5 text-left hover:bg-muted"
              aria-label={`Add ${f.name} to meal`}
            >
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{f.name}</div>
                <div className="text-xs text-fg-muted tabular">{fmt("calories", t.calories)} cal</div>
              </div>
              <span className={`flex h-8 min-w-8 items-center justify-center rounded-full px-2 text-xs font-bold ${n ? "bg-success/15 text-success" : "bg-muted"}`}>
                {n ? (
                  <>
                    <Check className="h-4 w-4" />
                    {n > 1 ? `${n}` : ""}
                  </>
                ) : (
                  <Plus className="h-4 w-4" />
                )}
              </span>
            </button>
          );
        })}
      </div>
      <OffCreditFor ingredients={list.flatMap((f) => f.ingredients)} />
    </div>
  );
}

function SearchPicker({ onAdd }: { onAdd: (ing: Ingredient) => void }) {
  const [q, setQ] = useState("");
  const [submitted, setSubmitted] = useState("");
  const [selected, setSelected] = useState<ReferenceFood | null>(null);
  const results = useQuery({
    queryKey: ["food-search", submitted],
    queryFn: () => api<{ results: ReferenceFood[] }>(`/api/foods/search?q=${encodeURIComponent(submitted)}`),
    enabled: submitted.length >= 2,
  });
  if (selected) return <FoodQuantityLogger food={selected} method="search" onCancel={() => setSelected(null)} onAdd={(i) => (onAdd(i), setSelected(null))} addLabel="Add to meal" />;
  return (
    <div className="space-y-2">
      <form className="flex gap-2" onSubmit={(e) => (e.preventDefault(), setSubmitted(q.trim()))}>
        <Input placeholder="Search foods (e.g. 2% milk)" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search foods" />
        <Button type="submit" disabled={q.trim().length < 2}>
          Search
        </Button>
      </form>
      {results.isFetching && (
        <div className="flex justify-center py-3">
          <Spinner />
        </div>
      )}
      {results.isError && <p className="px-1 text-sm text-danger">{errorMessage(results.error)}</p>}
      <div className="max-h-72 space-y-1.5 overflow-y-auto">
        {results.data?.results.map((r) => (
          <button key={`${r.source}-${r.id}`} onClick={() => setSelected(r)} className="w-full rounded-2xl border border-line px-3 py-2.5 text-left hover:bg-muted">
            <div className="truncate text-sm font-medium">{r.name}</div>
            <div className="text-xs text-fg-muted">
              {r.brand ? `${r.brand} · ` : ""}
              {fmt("calories", r.per100g.calories ?? null)} cal / 100 g
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}

function BarcodePicker({ onAdd }: { onAdd: (ing: Ingredient) => void }) {
  const [product, setProduct] = useState<ReferenceFood | null>(null);
  const [round, setRound] = useState(0);
  if (product)
    return (
      <FoodQuantityLogger
        food={product}
        method="barcode"
        onCancel={() => (setProduct(null), setRound((r) => r + 1))}
        onAdd={(i) => (onAdd(i), setProduct(null), setRound((r) => r + 1))}
        addLabel="Add to meal"
      />
    );
  return <BarcodeScanner key={round} compact onFound={setProduct} />;
}
