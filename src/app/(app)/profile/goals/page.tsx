"use client";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, History, Target } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { GOAL_HISTORY_KEY, GoalHistorySheet } from "@/components/goals/goal-history-sheet";
import { CalorieFloorWarning, fitMacros, SaveBar, TargetsEditor, type TargetValues } from "@/components/goals/targets-editor";
import { Card, cn, Field, Input, PageHeader, Section, Segmented, Select, Skeleton, Switch } from "@/components/ui/primitives";
import { api, errorMessage } from "@/lib/client/api";
import { useMe } from "@/lib/client/hooks";
import { todayIn } from "@/lib/dates";
import { goalForDate } from "@/lib/nutrition/goals";
import { calorieFloor } from "@/lib/nutrition/plan";
import { ACTIVITY_INFO, ageFromBirthDate, GOAL_INFO, macrosFromPercent, mifflinStJeor, rescaleMacros, type ActivityLevel, type Goal } from "@/lib/nutrition/targets";
import { displayWeightValue, formatWeight, lbToKg } from "@/lib/nutrition/units";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
type Override = { calories?: number; protein_g?: number; carbs_g?: number; fat_g?: number };

export default function GoalsPage() {
  const me = useMe();
  const qc = useQueryClient();
  const [t, setT] = useState<TargetValues | null>(null);
  const [goal, setGoal] = useState<Goal>("maintain");
  const [activity, setActivity] = useState<ActivityLevel | "">("");
  const [targetWeight, setTargetWeight] = useState("");
  const [limits, setLimits] = useState({ sugar_max_g: "", sat_fat_max_g: "", sodium_max_mg: "", cholesterol_max_mg: "" });
  const [overrides, setOverrides] = useState<Record<string, Override>>({});
  const [weekly, setWeekly] = useState(false);
  const [exerciseAdj, setExerciseAdj] = useState(false);
  const [adaptive, setAdaptive] = useState(true);
  const [advanced, setAdvanced] = useState(false);
  const [mode, setMode] = useState<"grams" | "percent">("grams");
  const [pct, setPct] = useState({ p: 30, c: 40, f: 30 });
  const [retro, setRetro] = useState(false);
  const [saving, setSaving] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const units = me.data?.profile.units ?? "imperial";

  const current = useMemo(() => (me.data ? goalForDate(me.data.goals, todayIn(me.data.profile.timezone)) : null), [me.data]);

  useEffect(() => {
    if (!me.data || t) return;
    const g = current;
    setT(g ? { calories: g.calories, protein_g: g.protein_g, carbs_g: g.carbs_g, fat_g: g.fat_g, fiber_g: g.fiber_g, water_ml: g.water_ml } : { calories: 2000, protein_g: 130, carbs_g: 220, fat_g: 65, fiber_g: 28, water_ml: 2500 });
    if (g) {
      setLimits({
        sugar_max_g: g.sugar_max_g?.toString() ?? "",
        sat_fat_max_g: g.sat_fat_max_g?.toString() ?? "",
        sodium_max_mg: g.sodium_max_mg?.toString() ?? "",
        cholesterol_max_mg: g.cholesterol_max_mg?.toString() ?? "",
      });
      setOverrides((g.day_overrides as Record<string, Override>) ?? {});
      setWeekly(g.weekly_budget_enabled);
      setExerciseAdj(g.exercise_adjust_enabled);
      setAdvanced(Object.keys(g.day_overrides ?? {}).length > 0 || g.weekly_budget_enabled || g.exercise_adjust_enabled);
    }
    const h = me.data.health;
    if (h?.goal) setGoal(h.goal as Goal);
    if (h?.activity_level) setActivity(h.activity_level as ActivityLevel);
    if (h?.target_weight_kg) setTargetWeight(displayWeightValue(Number(h.target_weight_kg), units).toFixed(1));
    setAdaptive(me.data.profile.preferences?.adaptiveRecommendations !== false);
  }, [me.data, current, t, units]);

  if (!me.data || !t) return <Skeleton className="m-4 h-96" />;
  const h = me.data.health;

  // Safe minimum, from the health profile (falls back to the sex-based floor).
  const floor = (() => {
    const kg = h?.starting_weight_kg ? Number(h.starting_weight_kg) : null;
    const age = h?.birth_date ? ageFromBirthDate(h.birth_date) : null;
    const bmr = h?.sex && kg && h.height_cm && age ? mifflinStJeor(h.sex, kg, Number(h.height_cm), age) : null;
    return h?.sex ? calorieFloor(h.sex, bmr) : null;
  })();

  const save = async () => {
    let values = t;
    if (mode === "percent") {
      if (pct.p + pct.c + pct.f !== 100) return toast.error("Macro percentages must add up to 100%.");
      values = { ...t, ...macrosFromPercent(t.calories, pct.p, pct.c, pct.f) };
    }
    if (values.calories < 500) return toast.error("Calorie target looks too low.");
    setSaving(true);
    const num = (s: string) => (s === "" ? null : Number(s));
    try {
      const tw = targetWeight ? (units === "imperial" ? lbToKg(Number(targetWeight)) : Number(targetWeight)) : null;
      await api("/api/goals", {
        method: "POST",
        json: {
          ...values,
          macro_mode: mode,
          sugar_max_g: num(limits.sugar_max_g),
          sat_fat_max_g: num(limits.sat_fat_max_g),
          sodium_max_mg: num(limits.sodium_max_mg),
          cholesterol_max_mg: num(limits.cholesterol_max_mg),
          day_overrides: Object.fromEntries(Object.entries(overrides).filter(([, v]) => v && Object.values(v).some((x) => x !== undefined && !Number.isNaN(x)))),
          weekly_budget_enabled: weekly,
          exercise_adjust_enabled: exerciseAdj,
          retroactive: retro,
          settings: { goal, activity_level: activity || null, target_weight_kg: tw && tw > 20 && tw <= 400 ? tw : null, adaptive_recommendations: adaptive },
        },
      });
      await qc.invalidateQueries({ queryKey: ["me"] });
      qc.invalidateQueries({ queryKey: GOAL_HISTORY_KEY });
      qc.invalidateQueries({ queryKey: ["progress"] });
      toast.success(retro ? "Targets updated for all days" : "Targets updated from today — past days keep their targets");
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setSaving(false);
  };

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader
        title="Goals & targets"
        back="/profile"
        action={
          <button onClick={() => setHistoryOpen(true)} className="rounded-full p-2 hover:bg-muted" aria-label="Targets history">
            <History className="h-5 w-5" />
          </button>
        }
      />
      <GoalHistorySheet
        open={historyOpen}
        onOpenChange={setHistoryOpen}
        units={units}
        onRestored={async () => {
          await qc.invalidateQueries({ queryKey: ["me"] });
          qc.invalidateQueries({ queryKey: GOAL_HISTORY_KEY });
          qc.invalidateQueries({ queryKey: ["progress"] });
          setMode("grams");
          setT(null); // re-read the form from the restored targets
        }}
      />
      <div className="space-y-5 px-4">
        <Section title="Your goal">
          <Card className="space-y-3 p-4" data-testid="goal-summary">
            <div className="flex items-center gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                <Target className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <div className="font-semibold">{GOAL_INFO[goal]?.label ?? "No goal set"}</div>
                <div className="text-sm text-fg-muted">
                  {[activity ? ACTIVITY_INFO[activity as ActivityLevel].label : null, targetWeight ? `Goal ${formatWeight(units === "imperial" ? lbToKg(Number(targetWeight)) : Number(targetWeight), units)}` : null].filter(Boolean).join(" · ") || "Answer a few quick questions to set your targets"}
                </div>
              </div>
            </div>
            <Link href="/profile/goals/change" className="flex h-12 w-full items-center justify-center gap-1.5 rounded-2xl bg-primary font-semibold text-white transition active:scale-[0.99]">
              Change goal <ChevronRight className="h-4 w-4" />
            </Link>
            <p className="text-xs text-fg-subtle">About a minute. Your current targets stay in History, so you can switch back anytime.</p>
          </Card>
        </Section>

        <Section title="Daily targets">
          <Card className="space-y-3 p-4">
            <Segmented size="sm" value={mode} onChange={setMode} options={[{ value: "grams", label: "Grams" }, { value: "percent", label: "Percent" }]} />
            {mode === "grams" ? (
              <TargetsEditor
                value={t}
                onChange={setT}
                units={units}
                floor={floor}
                onRecalcMacros={() => setT(fitMacros(t))}
              />
            ) : (
              <div className="space-y-3">
                <Field label="Daily calories" htmlFor="pc-cal">
                  <Input id="pc-cal" inputMode="numeric" value={t.calories || ""} onChange={(e) => setT({ ...t, calories: Number(e.target.value) || 0 })} />
                </Field>
                <CalorieFloorWarning calories={t.calories} floor={floor} onUseFloor={(f) => setT({ ...t, calories: f })} />
                <div className="grid grid-cols-3 gap-2">
                  {(["p", "c", "f"] as const).map((k) => (
                    <Field key={k} label={`${k === "p" ? "Protein" : k === "c" ? "Carbs" : "Fat"} %`} htmlFor={`pc-${k}`}>
                      <Input id={`pc-${k}`} inputMode="numeric" value={pct[k]} onChange={(e) => setPct({ ...pct, [k]: Number(e.target.value) || 0 })} />
                    </Field>
                  ))}
                </div>
                <p className={cn("text-xs", pct.p + pct.c + pct.f === 100 ? "text-fg-muted" : "text-warning")}>
                  Total {pct.p + pct.c + pct.f}% → {Object.values(macrosFromPercent(t.calories, pct.p, pct.c, pct.f)).join(" / ")} g (P/C/F)
                </p>
              </div>
            )}
            {current && t.calories !== current.calories && mode === "grams" && (
              <button className="text-xs font-semibold text-primary" onClick={() => setT({ ...t, ...rescaleMacros(current.calories, t.calories, t.protein_g, t.carbs_g, t.fat_g) })}>
                Scale macros to the new calorie target
              </button>
            )}
          </Card>
        </Section>

        <Card>
          <button onClick={() => setAdvanced((a) => !a)} className="flex w-full items-center justify-between px-4 py-3.5 font-semibold" aria-expanded={advanced}>
            Advanced settings <ChevronDown className={cn("h-5 w-5 text-fg-subtle transition", advanced && "rotate-180")} />
          </button>
          {advanced && (
            <div className="space-y-5 border-t border-line p-4">
              <div>
                <div className="mb-2 text-sm font-semibold">Different targets by day</div>
                <p className="mb-2 text-xs text-fg-muted">Leave blank to use your daily targets. Useful for training vs. rest days.</p>
                <div className="space-y-1.5">
                  {DAYS.map((d, i) => {
                    const o = overrides[String(i)] ?? {};
                    const setO = (k: keyof Override, v: string) => {
                      const next = { ...o, [k]: v === "" ? undefined : Number(v) };
                      setOverrides({ ...overrides, [String(i)]: next });
                    };
                    return (
                      <div key={d} className="grid grid-cols-[2.5rem_1fr_1fr_1fr_1fr] items-center gap-1.5">
                        <span className="text-xs font-semibold">{d}</span>
                        {(["calories", "protein_g", "carbs_g", "fat_g"] as const).map((k) => (
                          <Input key={k} className="h-9 px-2 text-sm" inputMode="numeric" placeholder={k === "calories" ? "cal" : k[0].toUpperCase()} aria-label={`${d} ${k}`} value={o[k] ?? ""} onChange={(e) => setO(k, e.target.value.replace(/\D/g, ""))} />
                        ))}
                      </div>
                    );
                  })}
                </div>
              </div>
              <ToggleRow title="Weekly calorie budget" detail="See weekly totals on Progress. Daily targets are never redistributed automatically." checked={weekly} onChange={setWeekly} />
              <ToggleRow title="Add exercise calories" detail="Adds half of logged exercise calories to that day's target (estimates often run high, and your activity level already counts some exercise)." checked={exerciseAdj} onChange={setExerciseAdj} />
              <ToggleRow title="Adaptive recommendations" detail="After several weeks of data, Point & Eat may suggest a modest target change. Nothing changes without your approval." checked={adaptive} onChange={setAdaptive} />
              <div>
                <div className="mb-2 text-sm font-semibold">Optional limits</div>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      ["sugar_max_g", "Sugar max (g)"],
                      ["sat_fat_max_g", "Sat. fat max (g)"],
                      ["sodium_max_mg", "Sodium max (mg)"],
                      ["cholesterol_max_mg", "Cholesterol max (mg)"],
                    ] as const
                  ).map(([k, l]) => (
                    <Field key={k} label={l} htmlFor={`lim-${k}`}>
                      <Input id={`lim-${k}`} inputMode="numeric" value={limits[k]} onChange={(e) => setLimits({ ...limits, [k]: e.target.value.replace(/[^\d.]/g, "") })} />
                    </Field>
                  ))}
                </div>
              </div>
            </div>
          )}
        </Card>

        <label className="flex items-center justify-between gap-3 px-1 text-sm">
          <span>
            <span className="block font-medium">Also apply to past days</span>
            <span className="block text-xs text-fg-muted">Off: history keeps the targets that applied at the time.</span>
          </span>
          <Switch checked={retro} onChange={setRetro} label="Apply to past days" />
        </label>
        <p className="px-1 text-xs text-fg-subtle">Targets are estimates, not medical advice. <Link href="/profile/how-we-calculate" className="font-semibold text-primary underline">How we calculate</Link></p>
        <SaveBar onSave={save} loading={saving} label="Save targets" />
      </div>
    </div>
  );
}

function ToggleRow({ title, detail, checked, onChange }: { title: string; detail: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div>
        <div className="text-sm font-semibold">{title}</div>
        <div className="text-xs text-fg-muted">{detail}</div>
      </div>
      <Switch checked={checked} onChange={onChange} label={title} />
    </div>
  );
}
