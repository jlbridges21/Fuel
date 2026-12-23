"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CalendarClock, Camera, Check, ChevronDown, ChevronLeft, Copy, ImageOff, Info, MoreHorizontal, Plus, ScanLine, Sparkles, Star, Trash2, Undo2, Wand2, X } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { MEAL_LABEL } from "@/components/home/food-feed";
import { BarcodeScanner } from "@/components/log/barcode-scanner";
import type { ReferenceFood } from "@/components/log/food-quantity";
import { VoiceInput } from "@/components/log/voice-input";
import { useEntryActions } from "@/components/meal/entry-actions";
import { IngredientEditor } from "@/components/meal/ingredient-editor";
import { MealThumb } from "@/components/meal/meal-thumb";
import { OffCredit, OffCreditFor } from "@/components/ui/off-credit";
import { Button, Card, cn, Field, Input, Segmented, Skeleton, Tag, Textarea } from "@/components/ui/primitives";
import { Sheet } from "@/components/ui/sheet";
import { useAiConsent } from "@/lib/client/ai-consent";
import { api, ApiError, errorMessage, haptic } from "@/lib/client/api";
import { compressImage, removeUploads, uploadImage } from "@/lib/client/image";
import { useMe, useRefreshNutrition, type DayResponse } from "@/lib/client/hooks";
import { formatTime, prettyDate } from "@/lib/dates";
import { entryTotals, fmt, PORTION_PRESETS } from "@/lib/nutrition/calc";
import { calorieRange, LOW_CONFIDENCE, scoreFromLabel } from "@/lib/nutrition/learning";
import { MEAL_TYPES, NUTRIENT_META, SECONDARY_KEYS, SOURCE_LABEL, type FoodEntry, type Ingredient } from "@/lib/nutrition/types";

function MealInner() {
  const route = useParams<{ id?: string }>();
  const params = useSearchParams();
  // /meal/<id> on the web, /meal?id=<id> in the iPhone app (see mealHref).
  const id = route.id ?? params.get("id") ?? "";
  const isNew = params.get("new") === "1";
  const router = useRouter();
  const qc = useQueryClient();
  const me = useMe();
  const refresh = useRefreshNutrition();
  const actions = useEntryActions();
  const q = useQuery({
    queryKey: ["entry", id],
    queryFn: () => api<{ entry: FoodEntry }>(`/api/entries/${id}`),
    retry: false,
    // Coming from Home the meal is already here: show it at once, then check for changes.
    initialData: () => {
      for (const [, day] of qc.getQueriesData<DayResponse>({ queryKey: ["day"] })) {
        const known = day?.entries?.find((e) => e.id === id);
        if (known) return { entry: known };
      }
    },
    initialDataUpdatedAt: 0,
  });
  const entry = q.data?.entry;

  const [mult, setMult] = useState<number | null>(null);
  const [customPct, setCustomPct] = useState("");
  const [fixOpen, setFixOpen] = useState(false);
  const [fixPrefill, setFixPrefill] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [editIdx, setEditIdx] = useState<number | "new" | null>(null);
  const [showMore, setShowMore] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [nameEdit, setNameEdit] = useState<string | null>(null);
  const multTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [photoFailed, setPhotoFailed] = useState(false);

  useEffect(() => {
    if (entry) setMult(entry.serving_multiplier);
  }, [entry]);

  const current = useMemo(() => (entry ? { ...entry, serving_multiplier: mult ?? entry.serving_multiplier } : null), [entry, mult]);
  const totals = current ? entryTotals(current) : null;
  const score = entry && entry.source !== "user" ? (entry.ai_meta.confidence_score ?? scoreFromLabel(entry.confidence)) : null;
  const lowConfidence = Boolean(entry && score !== null && score < LOW_CONFIDENCE && !entry.ai_meta.confirmed);
  const range = lowConfidence && totals?.calories ? calorieRange(totals.calories, score!) : null;

  if (q.isError && !entry)
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 p-8 text-center">
        <p className="text-fg-muted">{errorMessage(q.error)}</p>
        <Button onClick={() => router.replace("/")}>Back to home</Button>
      </div>
    );
  if (!entry || !current || !totals) return <MealSkeleton />;

  const tz = me.data?.profile.timezone ?? entry.timezone;
  const setEntry = (e: FoodEntry) => {
    qc.setQueryData(["entry", id], { entry: e });
    refresh();
  };

  const saveIngredients = async (ingredients: Ingredient[]) => {
    try {
      const res = await api<{ entry: FoodEntry }>(`/api/entries/${id}`, { method: "PATCH", json: { version: entry.version, ingredients } });
      setEntry(res.entry);
      haptic("success");
    } catch (e) {
      toast.error(errorMessage(e));
      q.refetch();
    }
  };

  // Portion changes are pure math (no AI). Base ingredients are preserved; only the multiplier changes.
  const changePortion = (m: number) => {
    if (!(m > 0) || m > 50) return;
    setMult(m);
    if (multTimer.current) clearTimeout(multTimer.current);
    multTimer.current = setTimeout(async () => {
      const updated = await actions.update(entry, { serving_multiplier: m });
      if (updated) qc.setQueryData(["entry", id], { entry: updated });
    }, 400);
  };

  const undoFix = async () => {
    try {
      const res = await api<{ entry: FoodEntry }>(`/api/entries/${id}`, { method: "PATCH", json: { version: entry.version, undo: true } });
      setEntry(res.entry);
      toast.success("Change undone");
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const pct = Math.round((mult ?? 1) * 100);
  const changeSummary = entry.ai_meta?.change_summary;

  return (
    <div className="mx-auto max-w-xl pb-10">
      {/* Photo header */}
      <div className="relative">
        {entry.photo_url && !photoFailed ? (
          // eslint-disable-next-line @next/next/no-img-element -- private signed URL (may expire; falls back to placeholder)
          <img src={entry.photo_url} alt={entry.name} onError={() => setPhotoFailed(true)} className="bleed-r aspect-[4/3] w-full object-cover" />
        ) : (
          <div className="bleed-r pt-safe flex aspect-[5/2] w-full items-end justify-center bg-gradient-to-b from-primary-soft to-bg pb-4">
            <MealThumb url={null} size={72} />
          </div>
        )}
        <div className="pt-safe absolute inset-x-0 top-2 flex items-center justify-between px-3">
          <button onClick={() => (isNew ? router.replace("/") : router.back())} className="flex h-11 w-11 items-center justify-center rounded-full bg-black/35 text-white backdrop-blur" aria-label="Back">
            <ChevronLeft className="h-6 w-6" />
          </button>
          <button onClick={() => setMenuOpen(true)} className="flex h-11 w-11 items-center justify-center rounded-full bg-black/35 text-white backdrop-blur" aria-label="More actions">
            <MoreHorizontal className="h-5 w-5" />
          </button>
        </div>
      </div>

      <div className="relative -mt-6 space-y-4 rounded-t-[28px] bg-bg px-4 pt-5">
        {isNew && (
          <div className="fade-up flex items-center gap-2 rounded-2xl bg-success/10 px-3 py-2.5 text-sm font-medium text-success">
            <Check className="h-4 w-4" />
            <span className="flex-1">Logged to {prettyDate(entry.local_date)}</span>
            <button
              className="flex items-center gap-1 font-semibold"
              onClick={async () => {
                await actions.remove(entry, () => router.replace("/"));
              }}
            >
              <Undo2 className="h-4 w-4" /> Undo
            </button>
          </div>
        )}

        <div>
          {nameEdit !== null ? (
            <form
              className="flex gap-2"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!nameEdit.trim()) return;
                const u = await actions.update(entry, { name: nameEdit.trim() });
                if (u) setEntry(u);
                setNameEdit(null);
              }}
            >
              <Input autoFocus value={nameEdit} onChange={(e) => setNameEdit(e.target.value)} maxLength={200} aria-label="Meal name" />
              <Button type="submit">Save</Button>
            </form>
          ) : (
            <button onClick={() => setNameEdit(entry.name)} className="text-left text-2xl font-extrabold leading-tight tracking-tight" aria-label="Rename meal">
              {entry.name}
            </button>
          )}
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-sm text-fg-muted">
            <span>
              {prettyDate(entry.local_date)} · {formatTime(entry.logged_at, tz)}
            </span>
            <Tag tone={entry.source === "ai" ? "neutral" : "primary"}>{SOURCE_LABEL[entry.source]}</Tag>
            {score !== null && <Tag tone={lowConfidence ? "warning" : "neutral"}>confidence {score}/10</Tag>}
          </div>
        </div>

        <Segmented
          size="sm"
          value={entry.meal_type}
          onChange={async (v) => {
            const u = await actions.update(entry, { meal_type: v });
            if (u) setEntry(u);
          }}
          options={MEAL_TYPES.map((m) => ({ value: m, label: MEAL_LABEL[m] }))}
        />

        {/* Totals */}
        <Card className="p-4">
          <div className="flex items-end justify-between">
            <div>
              <div className="text-[40px] font-extrabold leading-none tracking-tight tabular" data-testid="meal-calories">
                {fmt("calories", totals.calories)}
              </div>
              <div className="text-sm text-fg-muted">
                calories{totals.incomplete.includes("calories") ? " (some unknown)" : ""}
                {score !== null && <span data-testid="meal-confidence"> · confidence {score}/10</span>}
              </div>
              {range && (
                <div className="text-sm text-fg-muted" data-testid="meal-range">
                  Likely {fmt("calories", range.low)}–{fmt("calories", range.high)}
                </div>
              )}
            </div>
            {changeSummary && entry.previous_snapshot ? (
              <button onClick={undoFix} className="flex items-center gap-1 rounded-full bg-muted px-3 py-1.5 text-xs font-semibold">
                <Undo2 className="h-3.5 w-3.5" /> Undo fix
              </button>
            ) : null}
          </div>
          <div className="mt-4 keep-columns grid grid-cols-3 gap-2">
            {(["protein_g", "carbs_g", "fat_g"] as const).map((k) => (
              <div key={k} className="rounded-2xl bg-muted px-3 py-2.5">
                <div className={cn("text-lg font-bold tabular", k === "protein_g" ? "text-protein" : k === "carbs_g" ? "text-carbs" : "text-fat")}>{fmt(k, totals[k])}g</div>
                <div className="text-xs text-fg-muted">{NUTRIENT_META[k].label}</div>
              </div>
            ))}
          </div>
          {changeSummary && <p className="mt-3 flex items-center gap-1.5 text-[13px] text-fg-muted"><Sparkles className="h-3.5 w-3.5 text-primary" /> {changeSummary}</p>}
          {entry.ai_meta.personal_adjustment && (
            <p className="mt-3 flex items-center gap-1.5 text-[13px] text-fg-muted" data-testid="personal-adjustment">
              <Sparkles className="h-3.5 w-3.5 text-primary" />
              <span className="flex-1">
                Adjusted {entry.ai_meta.personal_adjustment.factor > 1 ? "up" : "down"} {Math.round(Math.abs(entry.ai_meta.personal_adjustment.factor - 1) * 100)}% for your past corrections
              </span>
              <button onClick={undoAdjustment} className="font-semibold text-primary">
                Undo
              </button>
            </p>
          )}
        </Card>

        {lowConfidence && (
          <Card className="space-y-3 p-4" data-testid="low-confidence">
            <div className="flex items-center gap-2 font-semibold">
              <AlertTriangle className="h-4 w-4 text-warning" /> Low confidence ({score}/10)
            </div>
            <p className="text-sm text-fg-muted">
              {entry.ai_meta.confidence_reason ? `${entry.ai_meta.confidence_reason}. ` : ""}
              We logged {fmt("calories", totals.calories)} cal. Another angle with a fork or your hand in it, or a few words about the meal, usually fixes this.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="secondary" onClick={() => openFix("Here's another angle of the same meal, with a fork for scale.")}>
                <Camera className="h-4 w-4" /> Add a photo
              </Button>
              <Button variant="secondary" onClick={() => openFix("")}>
                <Wand2 className="h-4 w-4" /> Tell me more
              </Button>
            </div>
            <button onClick={confirmEstimate} className="w-full text-center text-sm font-semibold text-primary">
              Looks right, keep it
            </button>
          </Card>
        )}

        <Button size="lg" variant="outline" className="w-full border-primary/40 text-primary dark:text-primary-bright" onClick={() => openFix("")} disabled={me.data?.ai.features.correction === false}>
          <Wand2 className="h-5 w-5" /> Fix Results
        </Button>

        {/* Portion */}
        <Card className="space-y-3 p-4">
          <div className="flex items-center justify-between">
            <span className="font-semibold">Portion eaten</span>
            <span className="text-sm text-fg-muted tabular">{pct}% of meal</span>
          </div>
          <div className="grid grid-cols-6 gap-1.5">
            {PORTION_PRESETS.map((p) => (
              <button
                key={p.value}
                onClick={() => changePortion(p.value)}
                className={cn("h-10 rounded-xl text-sm font-semibold transition", Math.abs((mult ?? 1) - p.value) < 1e-6 ? "bg-primary text-white" : "bg-muted")}
                aria-label={`${p.label} serving`}
              >
                {p.label}×
              </button>
            ))}
          </div>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const n = Number(customPct);
              if (n > 0 && n <= 5000) changePortion(n / 100);
              setCustomPct("");
            }}
          >
            <Input inputMode="decimal" className="h-10" placeholder="Custom % (e.g. 60)" value={customPct} onChange={(e) => setCustomPct(e.target.value.replace(/[^\d.]/g, ""))} aria-label="Custom portion percent" />
            <Button size="sm" type="submit" className="h-10" disabled={!customPct}>
              Apply
            </Button>
          </form>
        </Card>

        {/* Ingredients */}
        <div>
          <div className="mb-2 flex items-center justify-between px-1">
            <h2 className="font-bold">Ingredients</h2>
            <button onClick={() => setEditIdx("new")} className="flex items-center gap-1 text-sm font-semibold text-primary">
              <Plus className="h-4 w-4" /> Add
            </button>
          </div>
          <Card className="divide-y divide-line overflow-hidden">
            {entry.ingredients.map((ing, i) => (
              <button key={i} onClick={() => setEditIdx(i)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-muted/50">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate font-medium">{ing.name}</span>
                    {ing.is_assumed && <Tag className="px-1.5 py-0">assumed</Tag>}
                  </div>
                  <div className="text-xs text-fg-muted tabular">
                    {Math.round(ing.quantity * current.serving_multiplier * 100) / 100} {ing.unit}
                    {ing.grams !== null && ing.unit !== "g" ? ` · ~${Math.round(ing.grams * current.serving_multiplier)} g` : ""}
                    {" · "}
                    <span className={ing.source === "ai" ? "" : "text-primary dark:text-primary-bright"}>{SOURCE_LABEL[ing.source]}</span>
                  </div>
                </div>
                <div className="text-right text-sm tabular">
                  <div className="font-semibold">{fmt("calories", ing.calories === null ? null : ing.calories * current.serving_multiplier)}</div>
                  <div className="text-[11px] text-fg-subtle">cal</div>
                </div>
              </button>
            ))}
          </Card>
          <OffCreditFor ingredients={entry.ingredients} className="mt-1.5" />
        </div>

        {/* More nutrition */}
        <Card>
          <button onClick={() => setShowMore((s) => !s)} className="flex w-full items-center justify-between px-4 py-3.5" aria-expanded={showMore}>
            <span className="font-semibold">More nutrition</span>
            <ChevronDown className={cn("h-5 w-5 text-fg-subtle transition", showMore && "rotate-180")} />
          </button>
          {showMore && (
            <div className="space-y-2 border-t border-line px-4 py-3 text-sm">
              {SECONDARY_KEYS.map((k) => (
                <div key={k} className="flex justify-between">
                  <span className="text-fg-muted">{NUTRIENT_META[k].label}</span>
                  <span className="font-semibold tabular">
                    {totals[k] === null ? <span className="font-normal text-fg-subtle">unknown</span> : fmt(k, totals[k], true)}
                    {totals[k] !== null && totals.incomplete.includes(k) && <span className="ml-1 text-[11px] font-normal text-fg-subtle">(partial)</span>}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>

        {(entry.ai_meta?.assumptions?.length || entry.ai_meta?.uncertainties?.length || entry.ai_meta?.label) && (
          <Card className="space-y-2 p-4 text-[13px] text-fg-muted">
            <div className="flex items-center gap-1.5 font-semibold text-fg">
              <Info className="h-4 w-4" /> About this estimate
            </div>
            {entry.ai_meta.portion_note && <p>{entry.ai_meta.portion_note}</p>}
            {entry.ai_meta.assumptions?.map((a) => <p key={a}>• {a}</p>)}
            {entry.ai_meta.uncertainties?.map((a) => <p key={a}>• {a}</p>)}
            {entry.ai_meta.label?.missing?.length ? <p>Label fields not readable: {entry.ai_meta.label.missing.join(", ")}</p> : null}
            {entry.source === "ai" && <p className="text-fg-subtle">Portions from photos are estimates. Use Fix Results or edit an ingredient if something looks off.</p>}
          </Card>
        )}

        <p className="px-1 text-xs text-fg-subtle">
          Calories and nutrients are estimates, not medical advice.{" "}
          <Link href="/profile/how-we-calculate" className="font-semibold text-primary underline">
            How we calculate
          </Link>
        </p>

        <NotesCard entry={entry} onSaved={setEntry} />

        {isNew && (
          <Button size="lg" className="w-full" onClick={() => router.replace("/")}>
            Done
          </Button>
        )}
      </div>

      {/* Fix Results */}
      <Sheet open={fixOpen} onOpenChange={setFixOpen} title="Fix Results" description="Tell us what's wrong, or add a photo or barcode of what you actually ate.">
        <FixResults
          key={fixPrefill}
          initialText={fixPrefill}
          entry={entry}
          onFixed={({ entry: e, summary, changed }) => {
            setEntry(e);
            setFixOpen(false);
            if (changed === false) toast.info(summary);
            else toast.success(summary || "Meal updated", { action: { label: "Undo", onClick: () => void undoFixFor(e) } });
          }}
          voiceAvailable={Boolean(me.data?.integrations.transcription && me.data?.ai.features.transcription)}
        />
      </Sheet>

      {/* Ingredient editor */}
      <Sheet open={editIdx !== null} onOpenChange={(o) => !o && setEditIdx(null)} title={editIdx === "new" ? "Add ingredient" : "Edit ingredient"}>
        {editIdx !== null && (
          <IngredientEditor
            key={String(editIdx)}
            isNew={editIdx === "new"}
            initial={
              editIdx === "new"
                ? { name: "", quantity: 1, unit: "serving", grams: null, calories: null, protein_g: null, carbs_g: null, fat_g: null, fiber_g: null, sugar_g: null, sat_fat_g: null, sodium_mg: null, cholesterol_mg: null, source: "user" }
                : entry.ingredients[editIdx]
            }
            onSave={async (ing) => {
              const list = [...entry.ingredients];
              if (editIdx === "new") list.push(ing);
              else list[editIdx] = ing;
              setEditIdx(null);
              await saveIngredients(list);
            }}
            onDelete={
              editIdx !== "new" && entry.ingredients.length > 1
                ? async () => {
                    const list = entry.ingredients.filter((_, i) => i !== editIdx);
                    setEditIdx(null);
                    await saveIngredients(list);
                  }
                : undefined
            }
          />
        )}
      </Sheet>

      {/* Actions menu */}
      <Sheet open={menuOpen} onOpenChange={setMenuOpen} title="Meal actions">
        <div className="divide-y divide-line overflow-hidden rounded-2xl border border-line">
          <MenuButton icon={<Star className="h-5 w-5" />} label="Save to favorites" onClick={async () => (await actions.favorite(entry), setMenuOpen(false))} />
          <MenuButton icon={<Copy className="h-5 w-5" />} label="Log again today" onClick={async () => (await actions.duplicate(entry, me.data ? new Date().toLocaleDateString("en-CA", { timeZone: tz }) : entry.local_date), setMenuOpen(false))} />
          <MenuButton icon={<CalendarClock className="h-5 w-5" />} label="Change date or time" onClick={() => (setMenuOpen(false), setMoveOpen(true))} />
          {entry.photo_id && (
            <MenuButton
              icon={<ImageOff className="h-5 w-5" />}
              label="Delete photo (keep meal)"
              onClick={async () => {
                setMenuOpen(false);
                try {
                  await api(`/api/entries/${id}/photo`, { method: "DELETE" });
                  q.refetch();
                  refresh();
                  toast.success("Photo deleted");
                } catch (e) {
                  toast.error(errorMessage(e));
                }
              }}
            />
          )}
          <MenuButton icon={<Trash2 className="h-5 w-5" />} label="Delete meal" danger onClick={async () => (setMenuOpen(false), await actions.remove(entry, () => router.replace("/")))} />
        </div>
      </Sheet>

      <Sheet open={moveOpen} onOpenChange={setMoveOpen} title="Date & time">
        <MoveForm
          entry={entry}
          tz={tz}
          onSave={async (local_date, time) => {
            const u = await actions.update(entry, { local_date, time });
            if (u) setEntry(u);
            setMoveOpen(false);
          }}
        />
      </Sheet>
    </div>
  );

  function openFix(prefill: string) {
    setFixPrefill(prefill);
    setFixOpen(true);
  }

  async function confirmEstimate() {
    if (!entry) return;
    try {
      const res = await api<{ entry: FoodEntry }>(`/api/entries/${entry.id}`, { method: "PATCH", json: { version: entry.version, confirm_estimate: true } });
      setEntry(res.entry);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function undoAdjustment() {
    if (!entry) return;
    try {
      const res = await api<FixResponse>(`/api/entries/${entry.id}/fix`, { method: "POST", json: { version: entry.version, undo_adjustment: true } });
      setEntry(res.entry);
      toast.success(res.summary);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function undoFixFor(e: FoodEntry) {
    try {
      const res = await api<{ entry: FoodEntry }>(`/api/entries/${e.id}`, { method: "PATCH", json: { version: e.version, undo: true } });
      setEntry(res.entry);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }
}

type FixResponse = { entry: FoodEntry; summary: string; changed?: boolean };

function FixResults({ entry, onFixed, voiceAvailable, initialText = "" }: { entry: FoodEntry; onFixed: (r: FixResponse) => void; voiceAvailable: boolean; initialText?: string }) {
  const consent = useAiConsent();
  const [text, setText] = useState(initialText);
  const [busy, setBusy] = useState(false);
  const [photos, setPhotos] = useState<Array<{ file: Blob; url: string }>>([]);
  const [product, setProduct] = useState<ReferenceFood | null>(null);
  const [scanning, setScanning] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const suggestions = ["I only ate half", "This meal was 700 calories total", "That's diet soda, not regular", "Cooked in 1 tbsp olive oil", "Remove the sauce"];
  const canSubmit = text.trim().length >= 2 || photos.length > 0 || Boolean(product);

  const urls = useRef<string[]>([]);
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), []);
  const dropPhoto = (url: string) => {
    URL.revokeObjectURL(url);
    setPhotos((ps) => ps.filter((x) => x.url !== url));
  };

  const submit = async () => {
    if (!canSubmit) return;
    setBusy(true);
    let paths: string[] = [];
    try {
      paths = await Promise.all(photos.map(async (p) => uploadImage(await compressImage(p.file, "label"), "meal-photos")));
      const res = await api<FixResponse>(`/api/entries/${entry.id}/fix`, {
        method: "POST",
        json: {
          text: text.trim(),
          version: entry.version,
          photo_paths: paths,
          product: product ? { id: product.id, name: product.name, brand: product.brand, per100g: product.per100g, serving: product.serving } : null,
        },
      });
      haptic(res.changed === false ? "light" : "success");
      onFixed(res);
      setText("");
      setPhotos([]);
      setProduct(null);
    } catch (e) {
      // The server removes attached photos itself; this covers uploads that never reached it.
      await removeUploads(paths);
      if (e instanceof ApiError && e.code === "ai_consent") {
        setBusy(false);
        if (await consent.ensure()) return submit();
        return;
      }
      toast.error(errorMessage(e));
    }
    setBusy(false);
  };

  if (scanning)
    return (
      <div className="space-y-3">
        <p className="text-sm text-fg-muted">Scan the package of the item that&apos;s wrong. We&apos;ll use its exact nutrition.</p>
        <BarcodeScanner compact onFound={(p) => (setProduct(p), setScanning(false))} />
        <Button variant="secondary" className="w-full" onClick={() => setScanning(false)}>
          Cancel
        </Button>
      </div>
    );

  return (
    <div className="space-y-3">
      <Textarea
        rows={3}
        autoFocus
        placeholder={product ? "e.g. “Use this instead of the flour tortilla”" : "e.g. “That's chicken thigh, not breast”"}
        value={text}
        onChange={(e) => setText(e.target.value)}
        maxLength={800}
        aria-label="Correction"
      />
      <VoiceInput serverAvailable={voiceAvailable} onText={(t, mode) => setText((c) => (mode === "replace" ? t : [c.trim(), t].filter(Boolean).join(" ")))} />

      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" onClick={() => fileRef.current?.click()} disabled={photos.length >= 2}>
          <Camera className="h-4 w-4" /> Add photo
        </Button>
        <Button variant="secondary" onClick={() => setScanning(true)}>
          <ScanLine className="h-4 w-4" /> Scan barcode
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          aria-label="Attach a photo"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f && photos.length < 2) {
              const url = URL.createObjectURL(f);
              urls.current.push(url);
              setPhotos((p) => [...p, { file: f, url }]);
            }
            e.target.value = "";
          }}
        />
      </div>

      {(photos.length > 0 || product) && (
        <div className="flex flex-wrap gap-2">
          {photos.map((p, i) => (
            <div key={p.url} className="relative">
              {/* eslint-disable-next-line @next/next/no-img-element -- local preview */}
              <img src={p.url} alt={`Attached photo ${i + 1}`} className="h-16 w-16 rounded-xl object-cover" />
              <button onClick={() => dropPhoto(p.url)} className="absolute -right-1.5 -top-1.5 rounded-full bg-fg p-0.5 text-bg" aria-label={`Remove photo ${i + 1}`}>
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
          {product && (
            <div className="flex max-w-full items-center gap-2 rounded-xl bg-primary-soft px-3 py-2 text-sm" data-testid="fix-product">
              <ScanLine className="h-4 w-4 shrink-0 text-primary" />
              <span className="min-w-0 truncate font-medium">
                {product.name}
                {product.brand ? ` · ${product.brand}` : ""}
              </span>
              <button onClick={() => setProduct(null)} className="shrink-0 text-fg-subtle" aria-label="Remove scanned product">
                <X className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>
      )}
      {(photos.length > 0 || product) && <p className="text-xs text-fg-muted">Say what it replaces, e.g. “this is the tortilla she used”. A label photo works too.</p>}
      {product && <OffCredit codes={[product.id]} className="text-left" />}

      {!photos.length && !product && (
        <div className="flex flex-wrap gap-2">
          {suggestions.map((s) => (
            <button key={s} onClick={() => setText(s)} className="rounded-full bg-muted px-3 py-1.5 text-[13px]">
              {s}
            </button>
          ))}
        </div>
      )}
      <Button size="lg" className="w-full" onClick={submit} loading={busy} disabled={!canSubmit}>
        <Wand2 className="h-5 w-5" /> Update meal
      </Button>
    </div>
  );
}

function NotesCard({ entry, onSaved }: { entry: FoodEntry; onSaved: (e: FoodEntry) => void }) {
  const actions = useEntryActions();
  const [notes, setNotes] = useState(entry.notes ?? "");
  const dirty = notes !== (entry.notes ?? "");
  return (
    <Card className="space-y-2 p-4">
      <Field label="Notes" htmlFor="notes">
        <Textarea id="notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} placeholder="Add a note" />
      </Field>
      {dirty && (
        <Button
          size="sm"
          onClick={async () => {
            const u = await actions.update(entry, { notes: notes.trim() || null });
            if (u) onSaved(u);
          }}
        >
          Save note
        </Button>
      )}
    </Card>
  );
}

function MoveForm({ entry, tz, onSave }: { entry: FoodEntry; tz: string; onSave: (d: string, t: string) => void }) {
  const curTime = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(entry.logged_at));
  const [d, setD] = useState(entry.local_date);
  const [t, setT] = useState(curTime);
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <Field label="Date" htmlFor="mv-d">
          <Input id="mv-d" type="date" value={d} onChange={(e) => setD(e.target.value)} />
        </Field>
        <Field label="Time" htmlFor="mv-t">
          <Input id="mv-t" type="time" value={t} onChange={(e) => setT(e.target.value)} />
        </Field>
      </div>
      <Button className="w-full" onClick={() => d && t && onSave(d, t)}>
        Save
      </Button>
    </div>
  );
}

function MenuButton({ icon, label, onClick, danger }: { icon: React.ReactNode; label: string; onClick: () => void; danger?: boolean }) {
  return (
    <button onClick={onClick} className={cn("flex w-full items-center gap-3 px-4 py-3.5 text-left text-[15px] font-medium hover:bg-muted", danger && "text-danger")}>
      {icon}
      {label}
    </button>
  );
}

function MealSkeleton() {
  return (
    <div className="mx-auto max-w-xl space-y-4">
      <Skeleton className="aspect-[4/3] w-full rounded-none" />
      <div className="space-y-3 px-4">
        <Skeleton className="h-8 w-2/3" />
        <Skeleton className="h-32" />
        <Skeleton className="h-24" />
      </div>
    </div>
  );
}

export default function MealPage() {
  return (
    <Suspense fallback={<MealSkeleton />}>
      <MealInner />
      <Link href="/" className="sr-only">
        Home
      </Link>
    </Suspense>
  );
}
