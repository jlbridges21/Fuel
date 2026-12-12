"use client";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Check, Info, Sparkles } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { GOAL_HISTORY_KEY } from "@/components/goals/goal-history-sheet";
import { Button, Card, cn, Field, Input, Segmented, Skeleton } from "@/components/ui/primitives";
import { settingsForDate } from "@/lib/activity/adjust";
import { api, errorMessage, haptic } from "@/lib/client/api";
import { useDay, useMe } from "@/lib/client/hooks";
import { todayIn } from "@/lib/dates";
import { goalForDate } from "@/lib/nutrition/goals";
import { DAILY_LIFE, EATING_STYLES, PACES, PLAN_GOALS, recommendPlan, type DailyLife, type EatingStyle, type Pace, type PlanGoal } from "@/lib/nutrition/plan";
import { ageFromBirthDate } from "@/lib/nutrition/targets";
import { displayWeightValue, feetInchesToCm, lbToKg, weightUnitLabel } from "@/lib/nutrition/units";

type Step = "goal" | "weight" | "life" | "training" | "style" | "review";
const ORDER: Step[] = ["goal", "weight", "life", "training", "style", "review"];
const WEEK = ["S", "M", "T", "W", "T", "F", "S"];
const WEEK_FULL = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export default function ChangeGoalPage() {
  const me = useMe();
  const router = useRouter();
  const qc = useQueryClient();
  const tz = me.data?.profile.timezone;
  const today = tz ? todayIn(tz) : null;
  const day = useDay(today);
  const units = me.data?.profile.units ?? "imperial";
  const unit = weightUnitLabel(units);
  const toKg = (v: string) => (v ? (units === "imperial" ? lbToKg(Number(v)) : Number(v)) : null);

  const [step, setStep] = useState<Step>("goal");
  const [ready, setReady] = useState(false);
  const [goal, setGoal] = useState<PlanGoal>("maintain");
  const [weight, setWeight] = useState("");
  const [target, setTarget] = useState("");
  const [pace, setPace] = useState<Pace>("steady");
  const [life, setLife] = useState<DailyLife>("some");
  const [runDays, setRunDays] = useState(0);
  const [liftDays, setLiftDays] = useState<number[]>([]);
  const [style, setStyle] = useState<EatingStyle>("balanced");
  // Only asked when missing from the profile.
  const [sex, setSex] = useState<"male" | "female" | "">("");
  const [birthDate, setBirthDate] = useState("");
  const [ft, setFt] = useState("");
  const [inch, setInch] = useState("");
  const [cm, setCm] = useState("");
  const [saving, setSaving] = useState(false);

  // Pre-fill from the profile and the last answers.
  useEffect(() => {
    if (ready || !me.data || !day.data) return;
    const h = me.data.health;
    const prefs = me.data.profile.preferences ?? {};
    const a = prefs.goalAnswers ?? {};
    const g = h?.goal;
    if (g && g in PLAN_GOALS) setGoal(g as PlanGoal);
    const latest = day.data.weights[0]?.weight_kg ?? (h?.starting_weight_kg ? Number(h.starting_weight_kg) : null);
    if (latest) setWeight(displayWeightValue(latest, units).toFixed(1));
    if (h?.target_weight_kg) setTarget(displayWeightValue(Number(h.target_weight_kg), units).toFixed(1));
    if (a.pace) setPace(a.pace);
    if (a.dailyLife) setLife(a.dailyLife);
    if (typeof a.runDaysPerWeek === "number") setRunDays(a.runDaysPerWeek);
    setLiftDays(prefs.training?.liftDays ?? []);
    setStyle(a.eatingStyle ?? (h?.protein_priority === "high" ? "high_protein" : "balanced"));
    setReady(true);
  }, [me.data, day.data, ready, units]);

  const h = me.data?.health;
  const profileSex = (h?.sex as "male" | "female" | null) ?? (sex || null);
  const age = h?.birth_date ? ageFromBirthDate(h.birth_date) : birthDate ? ageFromBirthDate(birthDate) : null;
  const heightCm = h?.height_cm ? Number(h.height_cm) : units === "imperial" ? (ft ? feetInchesToCm(Number(ft), Number(inch || 0)) : null) : cm ? Number(cm) : null;
  const missingProfile = !h?.sex || !h?.birth_date || !h?.height_cm;

  const workoutsAddedDaily = useMemo(() => {
    if (!me.data || !today) return false;
    const s = settingsForDate(me.data.activitySettings ?? [], today);
    const g = goalForDate(me.data.goals, today);
    return s.mode !== "fixed" || Boolean(g?.exercise_adjust_enabled);
  }, [me.data, today]);

  const answers = { goal, weightKg: toKg(weight) ?? 0, targetWeightKg: toKg(target), pace, dailyLife: life, runDaysPerWeek: runDays, liftDays, eatingStyle: style };
  const profile = { sex: profileSex ?? undefined, ageYears: age ?? undefined, heightCm: heightCm ?? undefined };
  // Cheap, so computed on every render.
  const plan = recommendPlan(answers, profile, { workoutsAddedDaily });
  const paceRates = Object.fromEntries(
    (Object.keys(PACES) as Pace[]).map((p) => {
      const r = recommendPlan({ ...answers, pace: p }, profile, { workoutsAddedDaily });
      return [p, r.ok ? Math.abs(r.kgPerWeek) : null];
    }),
  ) as Record<Pace, number | null>;

  if (!me.data || !day.data || !ready || !today) return <Skeleton className="m-4 h-96" />;
  const current = goalForDate(me.data.goals, today);
  const idx = ORDER.indexOf(step);
  const go = (s: Step) => {
    setStep(s);
    window.scrollTo(0, 0);
  };
  const needsTarget = goal === "lose" || goal === "gain_muscle";
  const weightOk = Number(weight) > 0 && (!missingProfile || (profileSex && age && heightCm));
  const canContinue = step === "weight" ? Boolean(weightOk) : true;
  const next = () => {
    if (step === "weight" && plan.ok === false && plan.reason === "under_18") return toast.error("Automatic targets are only calculated for adults.");
    if (step === "weight" && plan.ok === false) return toast.error("Check your weight and details — they look out of range.");
    haptic();
    go(ORDER[Math.min(idx + 1, ORDER.length - 1)]);
  };

  const save = async () => {
    if (!plan.ok) return;
    setSaving(true);
    try {
      const kg = toKg(weight)!;
      const latest = day.data!.weights[0]?.weight_kg ?? null;
      if (missingProfile) {
        await api("/api/me/health", { method: "PUT", json: { sex: profileSex, birth_date: h?.birth_date ?? (birthDate || null), height_cm: heightCm } });
      }
      if (latest === null || Math.abs(latest - kg) > 0.05) await api("/api/weight", { method: "POST", json: { weight_kg: Math.round(kg * 100) / 100, local_date: today } });
      const tw = needsTarget ? toKg(target) : null;
      await api("/api/me/health", {
        method: "PUT",
        json: {
          goal,
          activity_level: plan.activityLevel,
          target_weight_kg: tw && tw > 20 && tw <= 400 ? tw : null,
          rate_kg_per_week: plan.rateKgPerWeek,
          protein_priority: style === "high_protein" ? "high" : "standard",
          exercise_days_per_week: Math.min(14, runDays + liftDays.length),
        },
      });
      await api("/api/me", { method: "PATCH", json: { preferences: { training: { liftDays }, goalAnswers: { dailyLife: life, runDaysPerWeek: runDays, eatingStyle: style, pace } } } });
      await api("/api/goals", {
        method: "POST",
        json: {
          ...plan.targets,
          macro_mode: "grams",
          sugar_max_g: current?.sugar_max_g ?? null,
          sat_fat_max_g: current?.sat_fat_max_g ?? null,
          sodium_max_mg: current?.sodium_max_mg ?? null,
          cholesterol_max_mg: current?.cholesterol_max_mg ?? null,
          day_overrides: current?.day_overrides ?? {},
          weekly_budget_enabled: current?.weekly_budget_enabled ?? false,
          exercise_adjust_enabled: current?.exercise_adjust_enabled ?? false,
          source: "calculated",
          settings: { goal, activity_level: plan.activityLevel, target_weight_kg: tw && tw > 20 && tw <= 400 ? tw : null, adaptive_recommendations: me.data!.profile.preferences?.adaptiveRecommendations !== false },
        },
      });
      await qc.invalidateQueries({ queryKey: ["me"] });
      ["day", "progress", "training"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      qc.invalidateQueries({ queryKey: GOAL_HISTORY_KEY });
      haptic("success");
      toast.success("New goal saved — your previous targets are in History");
      router.replace("/profile/goals");
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setSaving(false);
  };

  const rate = (kgw: number | null) => (kgw === null ? "" : units === "imperial" ? `${(kgw / 0.45359237).toFixed(1)} lb` : `${kgw.toFixed(2)} kg`);

  return (
    <div className="pt-safe mx-auto flex min-h-dvh max-w-md flex-col px-5">
      <div className="flex h-14 items-center gap-3">
        <button onClick={() => (idx > 0 ? go(ORDER[idx - 1]) : router.back())} className="-ml-2 rounded-full p-2 hover:bg-muted" aria-label="Back">
          <ArrowLeft className="h-5 w-5" />
        </button>
        <div className="flex flex-1 gap-1.5" aria-hidden>
          {ORDER.map((s, i) => (
            <span key={s} className={cn("h-1.5 flex-1 rounded-full transition", i <= idx ? "bg-primary" : "bg-line")} />
          ))}
        </div>
        <Link href="/profile/goals" className="text-sm font-medium text-fg-muted">
          Cancel
        </Link>
      </div>

      <div className="flex-1 space-y-5 py-4">
        {step === "goal" && (
          <>
            <Heading title="What's your goal now?" sub="Pick the one that fits best today. You can change it anytime." />
            <div className="space-y-2.5">
              {(Object.keys(PLAN_GOALS) as PlanGoal[]).map((g) => (
                <Option key={g} selected={goal === g} onClick={() => setGoal(g)} title={PLAN_GOALS[g].label} detail={PLAN_GOALS[g].detail} />
              ))}
            </div>
          </>
        )}

        {step === "weight" && (
          <>
            <Heading title={needsTarget ? "Where are you now, and where to?" : "What do you weigh today?"} sub="Use your most recent weigh-in if you're not sure." />
            <Field label={`Current weight (${unit})`} htmlFor="cg-w">
              <Input id="cg-w" inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value.replace(/[^\d.]/g, ""))} />
            </Field>
            {needsTarget && (
              <>
                <Field label={`Goal weight (${unit}, optional)`} htmlFor="cg-t">
                  <Input id="cg-t" inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value.replace(/[^\d.]/g, ""))} />
                </Field>
                <div>
                  <div className="mb-2 text-sm font-semibold">How fast?</div>
                  <div className="grid grid-cols-3 gap-2">
                    {(Object.keys(PACES) as Pace[]).map((p) => (
                      <button key={p} type="button" aria-pressed={pace === p} onClick={() => setPace(p)} className={cn("rounded-2xl border bg-card px-2 py-3 text-center transition active:scale-[0.98]", pace === p ? "border-primary ring-4 ring-primary/15" : "border-line")}>
                        <span className="block font-semibold">{PACES[p].label}</span>
                        <span className="block text-xs text-fg-muted">{paceRates[p] !== null ? `≈ ${rate(paceRates[p])}/wk` : ""}</span>
                      </button>
                    ))}
                  </div>
                  <p className="mt-2 text-xs text-fg-subtle">{goal === "lose" ? "Steady is the sweet spot for most people. Point & Eat never goes below a safe minimum." : "Slower gains keep extra fat to a minimum."}</p>
                </div>
              </>
            )}
            {missingProfile && (
              <Card className="space-y-3 p-4">
                <div className="text-sm font-semibold">A few details for accurate targets</div>
                {!h?.sex && <Segmented value={sex || ("" as "male")} onChange={(v) => setSex(v)} options={[{ value: "female", label: "Female" }, { value: "male", label: "Male" }]} />}
                {!h?.birth_date && (
                  <Field label="Date of birth" htmlFor="cg-b">
                    <Input id="cg-b" type="date" value={birthDate} onChange={(e) => setBirthDate(e.target.value)} />
                  </Field>
                )}
                {!h?.height_cm &&
                  (units === "imperial" ? (
                    <div className="grid grid-cols-2 gap-2">
                      <Field label="Height (ft)" htmlFor="cg-ft">
                        <Input id="cg-ft" inputMode="numeric" value={ft} onChange={(e) => setFt(e.target.value.replace(/\D/g, ""))} />
                      </Field>
                      <Field label="(in)" htmlFor="cg-in">
                        <Input id="cg-in" inputMode="numeric" value={inch} onChange={(e) => setInch(e.target.value.replace(/\D/g, ""))} />
                      </Field>
                    </div>
                  ) : (
                    <Field label="Height (cm)" htmlFor="cg-cm">
                      <Input id="cg-cm" inputMode="numeric" value={cm} onChange={(e) => setCm(e.target.value.replace(/\D/g, ""))} />
                    </Field>
                  ))}
              </Card>
            )}
          </>
        )}

        {step === "life" && (
          <>
            <Heading title="Outside of workouts, how active is your day?" sub="Think of a typical weekday — work, errands, walking around." />
            <div className="space-y-2.5">
              {(Object.keys(DAILY_LIFE) as DailyLife[]).map((l) => (
                <Option key={l} selected={life === l} onClick={() => setLife(l)} title={DAILY_LIFE[l].label} detail={DAILY_LIFE[l].detail} />
              ))}
            </div>
          </>
        )}

        {step === "training" && (
          <>
            <Heading title="How do you train?" sub="A typical week. This also sets your lifting days for extra protein." />
            <div>
              <div className="mb-2 text-sm font-semibold">Run days per week</div>
              <div className="flex gap-1.5" role="group" aria-label="Run days per week">
                {[0, 1, 2, 3, 4, 5, 6].map((n) => (
                  <button key={n} type="button" aria-pressed={runDays === n} onClick={() => setRunDays(n)} className={cn("flex h-11 flex-1 items-center justify-center rounded-xl text-sm font-bold transition active:scale-95", runDays === n ? "bg-primary text-white" : "bg-muted text-fg-muted")}>
                    {n === 6 ? "6+" : n}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <div className="mb-2 text-sm font-semibold">Lifting days</div>
              <div className="flex gap-1.5" role="group" aria-label="Lifting days">
                {WEEK.map((w, i) => {
                  const on = liftDays.includes(i);
                  return (
                    <button key={i} type="button" aria-pressed={on} aria-label={WEEK_FULL[i]} onClick={() => setLiftDays(on ? liftDays.filter((x) => x !== i) : [...liftDays, i].sort())} className={cn("flex h-11 flex-1 items-center justify-center rounded-xl text-sm font-bold transition active:scale-95", on ? "bg-primary text-white" : "bg-muted text-fg-muted")}>
                      {w}
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 text-xs text-fg-subtle">Don&apos;t lift? Leave these empty.</p>
            </div>
            {runDays > 0 && (
              <p className="flex gap-2 rounded-2xl bg-muted p-3 text-sm text-fg-muted">
                <Info className="mt-0.5 h-4 w-4 shrink-0" />
                <span>On a Runna plan? Add it in Profile → Training plan and Point & Eat will plan extra carbs around your long runs.</span>
              </p>
            )}
          </>
        )}

        {step === "style" && (
          <>
            <Heading title="How do you like to eat?" sub="This only changes the balance of protein, carbs and fat." />
            <div className="space-y-2.5">
              {(Object.keys(EATING_STYLES) as EatingStyle[]).map((s) => (
                <Option key={s} selected={style === s} onClick={() => setStyle(s)} title={EATING_STYLES[s].label} detail={EATING_STYLES[s].detail} />
              ))}
            </div>
          </>
        )}

        {step === "review" && plan.ok && (
          <>
            <Heading title="Your new daily targets" sub={`For ${PLAN_GOALS[goal].label.toLowerCase()}${plan.weeksToGoal ? ` · about ${plan.weeksToGoal} weeks to your goal weight` : ""}.`} />
            <Card className="overflow-hidden" data-testid="plan-review">
              <div className="grid grid-cols-[1fr_auto_auto] items-center gap-x-4 border-b border-line px-4 py-2 text-xs font-semibold uppercase tracking-wide text-fg-subtle">
                <span />
                <span className="text-right">Now</span>
                <span className="text-right">New</span>
              </div>
              {(
                [
                  ["Calories", "calories", ""],
                  ["Protein", "protein_g", " g"],
                  ["Carbs", "carbs_g", " g"],
                  ["Fat", "fat_g", " g"],
                  ["Fiber", "fiber_g", " g"],
                  ["Water", "water_ml", ""],
                ] as const
              ).map(([label, k, suffix]) => {
                const nv = plan.targets[k];
                const ov = current ? (current[k] as number | null) : null;
                const fmt = (v: number | null) => (v === null || v === undefined ? "—" : k === "water_ml" ? (units === "imperial" ? `${Math.round(v / 29.5735)} fl oz` : `${(v / 1000).toFixed(1)} L`) : `${Math.round(v).toLocaleString()}${suffix}`);
                return (
                  <div key={k} className="grid grid-cols-[1fr_auto_auto] items-center gap-x-4 border-b border-line px-4 py-3 last:border-0">
                    <span className="font-medium">{label}</span>
                    <span className="text-right text-sm text-fg-muted tabular">{fmt(ov)}</span>
                    <span className={cn("text-right font-bold tabular", k === "calories" && "text-lg")}>{fmt(nv)}</span>
                  </div>
                );
              })}
            </Card>
            <div className="space-y-2">
              {plan.reasons.map((r) => (
                <p key={r} className="flex gap-2 text-sm text-fg-muted">
                  <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                  <span>{r}</span>
                </p>
              ))}
              <p className="flex gap-2 text-sm text-fg-muted">
                <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                <span>Estimated maintenance: about {plan.maintenance.toLocaleString()} cal a day.</span>
              </p>
            </div>
            <p className="text-xs text-fg-subtle">Changed your mind? Your current targets are saved in History on the Goals & targets screen. Targets are estimates, not medical advice.</p>
          </>
        )}
      </div>

      <div className="pb-safe sticky bottom-0 bg-bg py-4">
        {step === "review" ? (
          <Button size="lg" className="w-full" onClick={save} loading={saving} disabled={!plan.ok}>
            <Check className="h-5 w-5" /> Save my new goal
          </Button>
        ) : (
          <Button size="lg" className="w-full" onClick={next} disabled={!canContinue}>
            {step === "style" ? "See my targets" : "Continue"}
          </Button>
        )}
      </div>
    </div>
  );
}

function Heading({ title, sub }: { title: string; sub: string }) {
  return (
    <div>
      <h1 className="text-2xl font-extrabold leading-tight tracking-tight">{title}</h1>
      <p className="mt-1 text-sm text-fg-muted">{sub}</p>
    </div>
  );
}

function Option({ selected, onClick, title, detail }: { selected: boolean; onClick: () => void; title: string; detail: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={cn("flex w-full items-center gap-3 rounded-2xl border bg-card p-4 text-left transition active:scale-[0.99]", selected ? "border-primary ring-4 ring-primary/15" : "border-line")}
    >
      <span className="flex-1">
        <span className="block font-semibold">{title}</span>
        <span className="block text-sm text-fg-muted">{detail}</span>
      </span>
      <span className={cn("flex h-6 w-6 items-center justify-center rounded-full border-2", selected ? "border-primary bg-primary text-white" : "border-line")}>{selected && <Check className="h-4 w-4" />}</span>
    </button>
  );
}
