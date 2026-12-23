"use client";
import { AiGate } from "@/components/ai-consent";
import { mealHref, NATIVE } from "@/lib/native/flag";
import { openCamera } from "@/lib/native/scans";
import type { ScanView } from "@/lib/scan-types";
import { AlertTriangle, Star } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Analyzing } from "@/components/log/analyzing";
import { CameraCapture } from "@/components/log/camera";
import { HistoricalBanner, useLogContext } from "@/components/log/log-context";
import { Button, Card, Field, Input, PageHeader, Segmented } from "@/components/ui/primitives";
import type { LabelAnalysis } from "@/lib/ai/schemas";
import { api, errorMessage, haptic, newRequestId } from "@/lib/client/api";
import { useRefreshNutrition } from "@/lib/client/hooks";
import { compressImage, removeUploads, uploadImage } from "@/lib/client/image";
import { fmt } from "@/lib/nutrition/calc";
import { labelToIngredient, type LabelValues } from "@/lib/nutrition/label";
import { NUTRIENT_META, type FoodEntry, type NutrientKey } from "@/lib/nutrition/types";

const FIELDS: NutrientKey[] = ["calories", "protein_g", "carbs_g", "fat_g", "fiber_g", "sugar_g", "sat_fat_g", "sodium_mg", "cholesterol_mg"];

function LabelScreen() {
  const router = useRouter();
  // A label the iPhone app already sent off to be read.
  const scanId = useSearchParams().get("scan");
  const context = useLogContext();
  const [scan, setScan] = useState<ScanView | null>(null);
  const localDate = scan?.local_date ?? context.localDate;
  const refresh = useRefreshNutrition();
  const [stage, setStage] = useState<"camera" | "reading" | "confirm">(scanId ? "reading" : "camera");
  const [preview, setPreview] = useState<string | null>(null);
  const [path, setPath] = useState<string | null>(null);
  const [vals, setVals] = useState<LabelValues | null>(null);
  const [missing, setMissing] = useState<string[]>([]);
  const [amount, setAmount] = useState("1");
  const [saveFav, setSaveFav] = useState(false);
  const [saving, setSaving] = useState(false);
  const rid = useRef(newRequestId());

  const onCapture = async (files: Blob[]) => {
    const f = files[0];
    if (!f) return;
    setPreview(URL.createObjectURL(f));
    setStage("reading");
    try {
      const small = await compressImage(f, "label");
      const p = await uploadImage(small, "meal-photos");
      setPath(p);
      const { label } = await api<{ label: LabelAnalysis }>("/api/ai/label", { method: "POST", json: { path: p } });
      if (!label.is_nutrition_label) {
        toast.error("That doesn't look like a Nutrition Facts label. Try again with the label filling the frame.");
        void removeUploads([p]);
        setStage("camera");
        return;
      }
      show(label);
    } catch (e) {
      toast.error(errorMessage(e));
      setStage("camera");
    }
  };

  const show = (label: LabelAnalysis) => {
      setVals({
        name: [label.brand, label.product_name].filter(Boolean).join(" ") || "Packaged food",
        basis: label.basis,
        serving_text: label.serving_size_text,
        serving_grams: label.serving_grams,
        serving_ml: label.serving_ml,
        servings_per_container: label.servings_per_container,
        calories: label.calories,
        protein_g: label.protein_g,
        carbs_g: label.carbs_g,
        fat_g: label.fat_g,
        fiber_g: label.fiber_g,
        sugar_g: label.sugar_g,
        sat_fat_g: label.sat_fat_g,
        sodium_mg: label.sodium_mg,
        cholesterol_mg: label.cholesterol_mg,
      });
      setMissing(label.unreadable_fields);
      setAmount(label.basis === "per_100g" || label.basis === "per_100ml" ? String(label.serving_grams ?? 100) : "1");
      setStage("confirm");
  };

  const load = useEffectEvent(async (id: string) => {
    try {
      const r = await api<{ scan: ScanView }>(`/api/scans/${id}`);
      if (r.scan.status === "done" && r.scan.entry_id) return router.replace(mealHref(r.scan.entry_id));
      if (!r.scan.label) return router.replace("/");
      setScan(r.scan);
      show(r.scan.label);
    } catch (e) {
      toast.error(errorMessage(e));
      router.replace("/");
    }
  });
  useEffect(() => {
    if (scanId) void load(scanId);
    // The iPhone app takes the photo with its own camera, and the label comes back as a card on Home.
    else if (NATIVE) void openCamera({ mode: "label" }).then(() => router.replace("/"));
  }, [scanId, router]);

  const ingredient = useMemo(() => {
    if (!vals || !(Number(amount) > 0)) return null;
    try {
      return labelToIngredient(vals, Number(amount));
    } catch {
      return null;
    }
  }, [vals, amount]);

  const save = async () => {
    if (!vals || !ingredient) return;
    if (vals.calories === null) return toast.error("Please enter the calories from the label.");
    setSaving(true);
    try {
      const res = await api<{ entry: FoodEntry }>("/api/entries", {
        method: "POST",
        json: {
          // The scan becomes this meal, once.
          client_request_id: scanId ?? rid.current,
          name: vals.name,
          local_date: localDate,
          method: "label",
          ingredients: [ingredient],
          photo_path: path,
          ai_meta: { label: { serving_size: vals.serving_text, serving_grams: vals.serving_grams, servings_per_container: vals.servings_per_container, servings_consumed: Number(amount), missing } },
        },
      });
      if (saveFav) {
        // Save one serving as the favorite base.
        const base = labelToIngredient(vals, vals.basis === "per_100g" || vals.basis === "per_100ml" ? vals.serving_grams ?? 100 : 1);
        await api("/api/favorites", { method: "POST", json: { name: vals.name, kind: "product", ingredients: [base] } }).catch(() => toast.error("Couldn't save favorite."));
      }
      haptic("success");
      refresh();
      router.replace(mealHref(res.entry.id, { isNew: true }));
    } catch (e) {
      toast.error(errorMessage(e));
      setSaving(false);
    }
  };

  if (NATIVE && stage === "camera") return null;
  if (stage === "camera") return <CameraCapture frame="label" hint="Fit the Nutrition Facts panel in the frame" onCapture={onCapture} onClose={() => router.back()} />;
  if (stage === "reading") return <Analyzing imageUrl={preview} messages={["Reading the label…", "Finding serving size…", "Extracting nutrients…"]} />;

  const unitLabel = vals?.basis === "per_serving" ? "Servings eaten" : vals?.basis === "per_container" ? "Containers eaten" : vals?.basis === "per_100ml" ? "Milliliters" : "Grams eaten";

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="Confirm label" back />
      <HistoricalBanner />
      {vals && (
        <div className="space-y-4 px-4">
          {missing.length > 0 && (
            <div className="flex gap-2 rounded-2xl bg-warning/10 p-3 text-sm text-warning">
              <AlertTriangle className="h-5 w-5 shrink-0" />
              <span>Couldn&apos;t read: {missing.join(", ")}. Fill these in if you can — blank values stay “unknown”.</span>
            </div>
          )}
          <Field label="Product" htmlFor="lbl-name">
            <Input id="lbl-name" value={vals.name} onChange={(e) => setVals({ ...vals, name: e.target.value })} />
          </Field>
          <Card className="p-4">
            <div className="mb-3 text-sm text-fg-muted">
              Values {vals.basis === "per_serving" ? `per serving${vals.serving_text ? ` (${vals.serving_text})` : ""}` : vals.basis === "per_container" ? "per container" : vals.basis === "per_100ml" ? "per 100 ml" : "per 100 g"}
              {vals.servings_per_container ? ` · ${vals.servings_per_container} servings per container` : ""}
            </div>
            <div className="grid grid-cols-3 gap-2">
              {FIELDS.map((k) => (
                <Field key={k} label={`${NUTRIENT_META[k].label}${NUTRIENT_META[k].unit === "kcal" ? "" : ` (${NUTRIENT_META[k].unit})`}`} htmlFor={`lbl-${k}`}>
                  <Input
                    id={`lbl-${k}`}
                    inputMode="decimal"
                    className="h-10 px-3"
                    placeholder="?"
                    value={vals[k] ?? ""}
                    onChange={(e) => setVals({ ...vals, [k]: e.target.value === "" ? null : Number(e.target.value.replace(/[^\d.]/g, "")) })}
                  />
                </Field>
              ))}
            </div>
          </Card>
          <Field label={unitLabel}>
            {vals.basis === "per_serving" && (
              <Segmented
                size="sm"
                className="mb-2"
                value={["0.5", "1", "1.5", "2"].includes(amount) ? amount : "custom"}
                onChange={(v) => v !== "custom" && setAmount(v)}
                options={[{ value: "0.5", label: "½" }, { value: "1", label: "1" }, { value: "1.5", label: "1½" }, { value: "2", label: "2" }, { value: "custom", label: "Other" }]}
              />
            )}
            <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} aria-label={unitLabel} />
          </Field>
          {ingredient && (
            <div className="grid grid-cols-4 gap-2 text-center">
              {(["calories", "protein_g", "carbs_g", "fat_g"] as const).map((k) => (
                <div key={k} className="rounded-2xl bg-muted py-2">
                  <div className="font-bold tabular">{fmt(k, ingredient[k])}</div>
                  <div className="text-[11px] text-fg-muted">{NUTRIENT_META[k].label}</div>
                </div>
              ))}
            </div>
          )}
          <label className="flex items-center gap-3 rounded-2xl border border-line bg-card px-4 py-3">
            <Star className="h-5 w-5 text-carbs" />
            <span className="flex-1 text-sm font-medium">Save product to favorites</span>
            <input type="checkbox" className="h-5 w-5 accent-[var(--primary)]" checked={saveFav} onChange={(e) => setSaveFav(e.target.checked)} />
          </label>
          <Button size="lg" className="w-full" onClick={save} loading={saving} disabled={!ingredient}>
            Log food
          </Button>
        </div>
      )}
    </div>
  );
}

export default function LabelPage() {
  return (
    <AiGate>
      <Suspense>
        <LabelScreen />
      </Suspense>
    </AiGate>
  );
}
