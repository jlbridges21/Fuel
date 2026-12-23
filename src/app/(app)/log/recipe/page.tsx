"use client";
import { mealHref } from "@/lib/native/flag";
import { ChevronDown, ClipboardPaste, Link2, Minus, Plus, Utensils } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { HistoricalBanner, useLogContext } from "@/components/log/log-context";
import { Button, Card, cn, Field, Input, PageHeader, Switch } from "@/components/ui/primitives";
import { api, errorMessage, haptic, newRequestId } from "@/lib/client/api";
import { useRefreshNutrition } from "@/lib/client/hooks";
import { postOrQueue } from "@/lib/client/outbox";
import type { ParsedRecipe, RecipeNutrition } from "@/lib/nutrition/recipe";
import type { FoodEntry } from "@/lib/nutrition/types";

type Recipe = ParsedRecipe & { sourceUrl: string };
const KEYS = ["calories", "protein_g", "carbs_g", "fat_g", "fiber_g", "sugar_g", "sat_fat_g", "sodium_mg", "cholesterol_mg"] as const;
const PORTIONS = [0.5, 1, 1.5, 2];

/** Log a recipe from a link — reads the recipe's own published data, no AI. */
export default function RecipePage() {
  const router = useRouter();
  const refresh = useRefreshNutrition();
  const { localDate } = useLogContext();
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [recipe, setRecipe] = useState<Recipe | null>(null);
  const [manual, setManual] = useState({ calories: "", protein_g: "", carbs_g: "", fat_g: "" });
  const [servings, setServings] = useState(1);
  const [save, setSave] = useState(true);
  const [showIngredients, setShowIngredients] = useState(false);
  const rid = useRef(newRequestId());

  const read = async () => {
    setBusy(true);
    try {
      const r = await api<{ recipe: Recipe }>("/api/recipes/preview", { method: "POST", json: { url } });
      setRecipe(r.recipe);
      setServings(1);
      haptic("success");
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setBusy(false);
  };
  const paste = async () => {
    try {
      const t = await navigator.clipboard.readText();
      if (t) setUrl(t.trim());
    } catch {
      toast.info("Long-press the box and choose Paste.");
    }
  };

  // Per-serving values: from the page, or typed in when the page has none.
  const per: RecipeNutrition | null = recipe?.perServing
    ? recipe.perServing
    : manual.calories
      ? { calories: Number(manual.calories) || 0, protein_g: num(manual.protein_g), carbs_g: num(manual.carbs_g), fat_g: num(manual.fat_g), fiber_g: null, sugar_g: null, sat_fat_g: null, sodium_mg: null, cholesterol_mg: null }
      : null;
  const scaled = (k: (typeof KEYS)[number]) => (per && per[k] !== null ? Math.round(per[k]! * servings * 10) / 10 : null);

  const log = async () => {
    if (!recipe || !per) return;
    setBusy(true);
    const note = `From ${recipe.siteName ?? "a recipe link"}`;
    const ingredient = (qty: number) => ({
      name: recipe.title,
      quantity: qty,
      unit: "serving",
      grams: null,
      ...Object.fromEntries(KEYS.map((k) => [k, per[k] === null ? null : Math.round(per[k]! * qty * 10) / 10])),
      source: "user" as const,
      note,
    });
    try {
      if (save) {
        await api("/api/favorites", { method: "POST", json: { name: recipe.title.slice(0, 200), kind: "recipe", ingredients: [ingredient(1)] } }).catch(() => toast.info("Logged, but we couldn't save it to My meals this time."));
      }
      const res = await postOrQueue<{ entry: FoodEntry }>(
        "/api/entries",
        { client_request_id: rid.current, name: recipe.title.slice(0, 200), local_date: localDate, method: "manual", notes: `Recipe: ${recipe.sourceUrl}`.slice(0, 2000), ingredients: [ingredient(servings)] },
        { label: `${recipe.title}${scaled("calories") !== null ? ` · ${Math.round(scaled("calories")!)} cal` : ""}` },
      );
      haptic("success");
      if (res.queued) {
        // Stay here: changing screens can fail without a connection.
        toast.success("Saved offline. It'll sync when you're back online");
        rid.current = newRequestId();
        setBusy(false);
        return;
      }
      refresh();
      if (save) toast.success("Saved to My meals");
      router.replace(mealHref(res.data.entry.id, { isNew: true }));
    } catch (e) {
      toast.error(errorMessage(e));
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="Recipe link" back="/" />
      <div className="space-y-4 px-4 pb-10">
        <HistoricalBanner />
        {!recipe ? (
          <Card className="space-y-4 p-4">
            <div className="flex items-center gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                <Utensils className="h-5 w-5" />
              </span>
              <div>
                <div className="font-semibold">Log a recipe from a link</div>
                <div className="text-sm text-fg-muted">Paste a recipe page. Point & Eat reads its servings and nutrition, then you pick how much you ate.</div>
              </div>
            </div>
            <div className="flex gap-2">
              <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" aria-label="Recipe link" inputMode="url" autoCapitalize="off" autoCorrect="off" spellCheck={false} />
              <Button variant="secondary" onClick={paste} aria-label="Paste link" className="shrink-0 px-3">
                <ClipboardPaste className="h-4 w-4" />
              </Button>
            </div>
            <Button className="w-full" size="lg" onClick={read} loading={busy} disabled={url.trim().length < 8}>
              <Link2 className="h-4 w-4" /> Get recipe
            </Button>
            <p className="text-xs text-fg-subtle">Works with most recipe sites (AllRecipes, Food Network, NYT Cooking, food blogs…). Point & Eat reads the recipe&apos;s own published data, without AI.</p>
          </Card>
        ) : (
          <>
            <Card className="space-y-3 p-4" data-testid="recipe-preview">
              <div className="flex gap-3">
                {recipe.image && (
                  // eslint-disable-next-line @next/next/no-img-element -- remote recipe photo, shown as-is
                  <img src={recipe.image} alt="" className="h-16 w-16 shrink-0 rounded-xl object-cover" referrerPolicy="no-referrer" />
                )}
                <div className="min-w-0">
                  <div className="font-bold leading-tight">{recipe.title}</div>
                  <div className="text-sm text-fg-muted">
                    {recipe.siteName}
                    {recipe.servings ? ` · makes ${fmtServ(recipe.servings)} servings` : ""}
                  </div>
                </div>
              </div>
              {recipe.perServing ? (
                <div className="grid grid-cols-4 gap-2 text-center" aria-label="Nutrition per serving">
                  {(["calories", "protein_g", "carbs_g", "fat_g"] as const).map((k) => (
                    <div key={k} className="rounded-xl bg-muted px-1 py-2">
                      <div className="font-bold tabular">{recipe.perServing![k] === null ? "—" : Math.round(recipe.perServing![k]!)}</div>
                      <div className="text-[11px] text-fg-muted">{k === "calories" ? "cal" : `${k[0].toUpperCase()} g`}</div>
                    </div>
                  ))}
                  <div className="col-span-4 text-xs text-fg-subtle">Per serving, as published by the recipe</div>
                </div>
              ) : (
                <div className="space-y-2">
                  <p className="rounded-xl bg-amber-500/10 p-2.5 text-sm text-amber-700 dark:text-amber-300">This recipe doesn&apos;t publish nutrition. Enter it per serving if you know it.</p>
                  <div className="grid grid-cols-4 gap-2">
                    {(["calories", "protein_g", "carbs_g", "fat_g"] as const).map((k) => (
                      <Field key={k} label={k === "calories" ? "Cal" : `${k[0].toUpperCase()} (g)`} htmlFor={`r-${k}`}>
                        <Input id={`r-${k}`} inputMode="decimal" value={manual[k]} onChange={(e) => setManual({ ...manual, [k]: e.target.value.replace(/[^\d.]/g, "") })} />
                      </Field>
                    ))}
                  </div>
                </div>
              )}
              {recipe.ingredients.length > 0 && (
                <div>
                  <button type="button" onClick={() => setShowIngredients((v) => !v)} className="flex items-center gap-1 text-sm font-semibold text-primary" aria-expanded={showIngredients}>
                    {recipe.ingredients.length} ingredients <ChevronDown className={cn("h-4 w-4 transition", showIngredients && "rotate-180")} />
                  </button>
                  {showIngredients && (
                    <ul className="mt-2 space-y-1 text-sm text-fg-muted">
                      {recipe.ingredients.map((i, n) => (
                        <li key={n}>• {i}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </Card>

            <Card className="space-y-3 p-4">
              <div className="font-semibold">How much did you eat?</div>
              <div className="flex items-center justify-between">
                <button type="button" onClick={() => setServings((s) => Math.max(0.25, Math.round((s - 0.25) * 4) / 4))} className="flex h-11 w-11 items-center justify-center rounded-full bg-muted" aria-label="Less">
                  <Minus className="h-5 w-5" />
                </button>
                <div className="text-center">
                  <div className="font-display text-3xl font-extrabold tabular" data-testid="recipe-servings">
                    {fmtServ(servings)}
                  </div>
                  <div className="text-sm text-fg-muted">serving{servings === 1 ? "" : "s"}</div>
                </div>
                <button type="button" onClick={() => setServings((s) => Math.min(20, Math.round((s + 0.25) * 4) / 4))} className="flex h-11 w-11 items-center justify-center rounded-full bg-muted" aria-label="More">
                  <Plus className="h-5 w-5" />
                </button>
              </div>
              <div className="flex justify-center gap-2">
                {PORTIONS.map((p) => (
                  <button key={p} type="button" onClick={() => setServings(p)} className={cn("rounded-full px-3 py-1.5 text-sm font-semibold", servings === p ? "bg-primary text-white" : "bg-muted text-fg-muted")}>
                    {fmtServ(p)}
                  </button>
                ))}
              </div>
              {per && (
                <div className="text-center text-sm text-fg-muted" data-testid="recipe-total">
                  {Math.round(scaled("calories") ?? 0).toLocaleString()} cal · {Math.round(scaled("protein_g") ?? 0)}g P · {Math.round(scaled("carbs_g") ?? 0)}g C · {Math.round(scaled("fat_g") ?? 0)}g F
                </div>
              )}
              <label className="flex items-center justify-between border-t border-line pt-3 text-sm">
                <span>
                  <span className="block font-medium">Save to My meals</span>
                  <span className="block text-xs text-fg-muted">Log it again in one tap next time</span>
                </span>
                <Switch checked={save} onChange={setSave} label="Save to My meals" />
              </label>
            </Card>

            <Button size="lg" className="w-full" onClick={log} loading={busy} disabled={!per}>
              Log {fmtServ(servings)} serving{servings === 1 ? "" : "s"}
            </Button>
            <button type="button" onClick={() => setRecipe(null)} className="w-full text-center text-sm font-semibold text-fg-muted">
              Use a different link
            </button>
          </>
        )}
      </div>
    </div>
  );
}

function num(v: string): number | null {
  return v === "" ? null : Number(v) || 0;
}
function fmtServ(n: number): string {
  const whole = Math.floor(n);
  const frac = Math.round((n - whole) * 4) / 4;
  const f = frac === 0.25 ? "¼" : frac === 0.5 ? "½" : frac === 0.75 ? "¾" : "";
  return whole ? `${whole}${f}` : f || "0";
}
