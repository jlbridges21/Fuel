"use client";
import { HowWeCalculate } from "@/components/how-we-calculate";
import { Sheet } from "@/components/ui/sheet";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Check } from "lucide-react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { fitMacros, TargetsEditor, type TargetValues } from "@/components/goals/targets-editor";
import { Button, cn, Field, Input, Segmented } from "@/components/ui/primitives";
import { api, errorMessage } from "@/lib/client/api";
import { useMe } from "@/lib/client/hooks";
import { ACTIVITY_INFO, ageFromBirthDate, calculateTargets, GOAL_INFO, type ActivityLevel, type Goal } from "@/lib/nutrition/targets";
import { feetInchesToCm, lbToKg } from "@/lib/nutrition/units";

type Step = "welcome" | "goal" | "body" | "activity" | "extras" | "plan";
const ORDER: Step[] = ["welcome", "goal", "body", "activity", "extras", "plan"];

export default function OnboardingPage() {
  const [showHow, setShowHow] = useState(false);
  const me = useMe();
  const router = useRouter();
  const qc = useQueryClient();
  const [step, setStep] = useState<Step>("welcome");
  const [saving, setSaving] = useState(false);

  const [name, setName] = useState("");
  const [units, setUnits] = useState<"imperial" | "metric">("imperial");
  const [goal, setGoal] = useState<Goal>("maintain");
  const [birthDate, setBirthDate] = useState("");
  const [sex, setSex] = useState<"male" | "female" | "">("");
  const [ft, setFt] = useState("");
  const [inch, setInch] = useState("");
  const [cm, setCm] = useState("");
  const [weight, setWeight] = useState("");
  const [activity, setActivity] = useState<ActivityLevel | "">("");
  const [targetWeight, setTargetWeight] = useState("");
  const [rate, setRate] = useState<"slow" | "moderate" | "fast">("moderate");
  const [proteinHigh, setProteinHigh] = useState(false);
  const [targets, setTargets] = useState<TargetValues>({ calories: 2000, protein_g: 130, carbs_g: 220, fat_g: 65, fiber_g: 28, water_ml: 2500 });
  const [manual, setManual] = useState(false);

  useEffect(() => {
    if (me.data) {
      setName((n) => n || me.data!.profile.display_name || "");
      setUnits(me.data.profile.units);
    }
  }, [me.data]);

  const heightCm = units === "imperial" ? (ft ? feetInchesToCm(Number(ft), Number(inch || 0)) : null) : cm ? Number(cm) : null;
  const weightKg = weight ? (units === "imperial" ? lbToKg(Number(weight)) : Number(weight)) : null;
  const targetKg = targetWeight ? (units === "imperial" ? lbToKg(Number(targetWeight)) : Number(targetWeight)) : null;
  const age = birthDate ? ageFromBirthDate(birthDate) : null;
  const rateKg = goal === "lose" ? { slow: 0.25, moderate: 0.5, fast: 0.75 }[rate] : goal === "gain_muscle" ? { slow: 0.1, moderate: 0.25, fast: 0.4 }[rate] : null;

  const calc = useMemo(
    () => calculateTargets({ sex: sex || null, ageYears: age, heightCm, weightKg, activity: activity || null, goal, rateKgPerWeek: rateKg, proteinPriority: proteinHigh ? "high" : "standard" }),
    [sex, age, heightCm, weightKg, activity, goal, rateKg, proteinHigh],
  );

  const go = (s: Step) => {
    if (s === "plan") {
      if (calc.ok && !manual) setTargets(calc.targets);
    }
    setStep(s);
    window.scrollTo(0, 0);
  };
  const idx = ORDER.indexOf(step);
  const next = () => go(ORDER[Math.min(idx + 1, ORDER.length - 1)]);
  const back = () => go(ORDER[Math.max(idx - 1, 0)]);

  const finish = async () => {
    if (targets.calories < 500) return toast.error("Please enter a calorie target.");
    setSaving(true);
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      await api("/api/me", { method: "PATCH", json: { display_name: name.trim() || undefined, units, timezone: tz } });
      await api("/api/me/health", {
        method: "PUT",
        json: {
          birth_date: birthDate || null,
          sex: sex || null,
          height_cm: heightCm && heightCm > 50 ? Math.round(heightCm * 10) / 10 : null,
          starting_weight_kg: weightKg && weightKg > 20 ? weightKg : null,
          target_weight_kg: targetKg && targetKg > 20 ? targetKg : null,
          activity_level: activity || null,
          goal,
          rate_kg_per_week: rateKg,
          protein_priority: proteinHigh ? "high" : "standard",
        },
      });
      await api("/api/goals", {
        method: "POST",
        json: { ...targets, macro_mode: "grams", source: calc.ok && !manual ? "calculated" : "manual", retroactive: true },
      });
      if (weightKg && weightKg > 20) {
        await api("/api/weight", { method: "POST", json: { weight_kg: weightKg, local_date: new Date().toLocaleDateString("en-CA", { timeZone: tz }) } }).catch(() => undefined);
      }
      await api("/api/me", { method: "PATCH", json: { onboarding_completed: true } });
      await qc.invalidateQueries({ queryKey: ["me"] });
      router.replace("/");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const skipToManual = () => {
    setManual(true);
    setStep("plan");
  };

  return (
    <div className="pt-safe mx-auto flex min-h-dvh max-w-md flex-col px-5">
      <div className="flex h-14 items-center gap-3">
        {idx > 0 ? (
          <button onClick={back} className="-ml-2 rounded-full p-2 hover:bg-muted" aria-label="Back">
            <ArrowLeft className="h-5 w-5" />
          </button>
        ) : (
          <span className="w-9" />
        )}
        <div className="flex flex-1 gap-1.5">
          {ORDER.map((s, i) => (
            <span key={s} className={cn("h-1.5 flex-1 rounded-full transition", i <= idx ? "bg-primary" : "bg-line")} />
          ))}
        </div>
        {step !== "plan" ? (
          <button onClick={skipToManual} className="text-sm font-medium text-fg-muted">
            Skip
          </button>
        ) : (
          <span className="w-9" />
        )}
      </div>

      <div className="flex-1 py-4">
        {step === "welcome" && (
          <div className="fade-up space-y-6">
            <div className="relative h-48 overflow-hidden rounded-[28px] shadow-[var(--shadow)]">
              <Image src="/brand/photos/breakfast.jpg" alt="" fill priority sizes="(max-width: 640px) 100vw, 576px" className="object-cover object-[50%_62%]" />
              <div className="absolute inset-0 bg-[linear-gradient(180deg,transparent_35%,rgb(11_44_150/0.55)_70%,rgb(10_27_77/0.9))]" />
              <Image src="/icons/logo-horizontal-white.svg" alt="" width={135} height={32} className="absolute bottom-4 left-5 h-8 w-auto" />
            </div>
            <div className="text-center">
              <h1 className="font-display text-3xl font-extrabold">
                Welcome to <span className="whitespace-nowrap">Point & Eat</span>
              </h1>
              <p className="mt-2 text-fg-muted">A few quick questions to set your daily targets. About a minute.</p>
            </div>
            <Field label="What should we call you?" htmlFor="ob-name">
              <Input id="ob-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="First name" autoComplete="given-name" />
            </Field>
            <Field label="Units">
              <Segmented value={units} onChange={setUnits} options={[{ value: "imperial", label: "lb / ft / fl oz" }, { value: "metric", label: "kg / cm / ml" }]} />
            </Field>
          </div>
        )}

        {step === "goal" && (
          <div className="fade-up space-y-4">
            <h1 className="font-display text-2xl font-bold">What&apos;s your goal?</h1>
            <div className="space-y-2">
              {(Object.keys(GOAL_INFO) as Goal[]).map((g) => (
                <OptionCard key={g} selected={goal === g} onClick={() => setGoal(g)} title={GOAL_INFO[g].label} detail={GOAL_INFO[g].detail} />
              ))}
            </div>
          </div>
        )}

        {step === "body" && (
          <div className="fade-up space-y-4">
            <div>
              <h1 className="font-display text-2xl font-bold">About you</h1>
              <p className="text-sm text-fg-muted">Used only to estimate your energy needs. Skip anything you prefer not to share.</p>
            </div>
            <Field label="Date of birth" htmlFor="ob-dob">
              <Input id="ob-dob" type="date" value={birthDate} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setBirthDate(e.target.value)} />
            </Field>
            <Field label="Sex (for the metabolic formula)" hint="The Mifflin–St Jeor equation has male and female forms.">
              <Segmented value={sex || ("" as "male")} onChange={(v) => setSex(v)} options={[{ value: "male", label: "Male" }, { value: "female", label: "Female" }]} />
            </Field>
            {units === "imperial" ? (
              <Field label="Height">
                <div className="grid grid-cols-2 gap-2">
                  <Input inputMode="numeric" placeholder="ft" aria-label="Feet" value={ft} onChange={(e) => setFt(e.target.value.replace(/\D/g, ""))} />
                  <Input inputMode="numeric" placeholder="in" aria-label="Inches" value={inch} onChange={(e) => setInch(e.target.value.replace(/\D/g, ""))} />
                </div>
              </Field>
            ) : (
              <Field label="Height (cm)" htmlFor="ob-cm">
                <Input id="ob-cm" inputMode="decimal" value={cm} onChange={(e) => setCm(e.target.value.replace(/[^\d.]/g, ""))} />
              </Field>
            )}
            <Field label={`Current weight (${units === "imperial" ? "lb" : "kg"})`} htmlFor="ob-w">
              <Input id="ob-w" inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value.replace(/[^\d.]/g, ""))} />
            </Field>
          </div>
        )}

        {step === "activity" && (
          <div className="fade-up space-y-4">
            <h1 className="font-display text-2xl font-bold">How active are you?</h1>
            <div className="space-y-2">
              {(Object.keys(ACTIVITY_INFO) as ActivityLevel[]).map((a) => (
                <OptionCard key={a} selected={activity === a} onClick={() => setActivity(a)} title={ACTIVITY_INFO[a].label} detail={ACTIVITY_INFO[a].detail} />
              ))}
            </div>
          </div>
        )}

        {step === "extras" && (
          <div className="fade-up space-y-4">
            <h1 className="font-display text-2xl font-bold">A couple of extras</h1>
            <p className="-mt-2 text-sm text-fg-muted">Optional — you can change these anytime.</p>
            {goal !== "custom" && (
              <Field label={`Target weight (${units === "imperial" ? "lb" : "kg"})`} htmlFor="ob-tw">
                <Input id="ob-tw" inputMode="decimal" value={targetWeight} onChange={(e) => setTargetWeight(e.target.value.replace(/[^\d.]/g, ""))} />
              </Field>
            )}
            {(goal === "lose" || goal === "gain_muscle") && (
              <Field label="Pace" hint={goal === "lose" ? "Slow ≈ 0.5 lb/wk · Moderate ≈ 1 lb/wk · Faster ≈ 1.5 lb/wk (capped for safety)" : "Slower gains keep added fat lower."}>
                <Segmented value={rate} onChange={setRate} options={[{ value: "slow", label: "Slow" }, { value: "moderate", label: "Moderate" }, { value: "fast", label: "Faster" }]} />
              </Field>
            )}
            <label className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-card p-4">
              <span>
                <span className="block font-medium">Prioritize protein</span>
                <span className="block text-xs text-fg-muted">Slightly higher protein target</span>
              </span>
              <input type="checkbox" className="h-5 w-5 accent-[var(--primary)]" checked={proteinHigh} onChange={(e) => setProteinHigh(e.target.checked)} />
            </label>
          </div>
        )}

        {step === "plan" && (
          <div className="fade-up space-y-4">
            <div>
              <h1 className="font-display text-2xl font-bold">Your daily plan</h1>
              {calc.ok && !manual ? (
                <p className="text-sm text-fg-muted">
                  Estimated maintenance ≈ {calc.tdee.toLocaleString()} cal. Adjust anything below.
                </p>
              ) : (
                <p className="text-sm text-fg-muted">
                  {!calc.ok && calc.reason === "under_18"
                    ? "Automatic targets are only calculated for adults. Please enter targets from a healthcare professional."
                    : "Enter your targets below. You can go back and fill in your details to calculate them."}
                </p>
              )}
              {calc.ok && calc.notes.map((n) => (
                <p key={n} className="mt-1 text-xs text-warning">
                  {n}
                </p>
              ))}
            </div>
            <TargetsEditor value={targets} onChange={setTargets} units={units} onRecalcMacros={() => setTargets(fitMacros(targets))} />
            <div className="text-xs text-fg-subtle">These targets are estimates to guide you, not medical advice. <button type="button" onClick={() => setShowHow(true)} className="font-semibold text-primary underline">How we calculate</button>
              <Sheet open={showHow} onOpenChange={setShowHow} title="How we calculate">
                <HowWeCalculate />
              </Sheet></div>
          </div>
        )}
      </div>

      <div className="pb-safe sticky bottom-0 bg-bg py-4">
        {step === "plan" ? (
          <Button size="lg" className="w-full" onClick={finish} loading={saving}>
            <Check className="h-5 w-5" /> Start using Point & Eat
          </Button>
        ) : (
          <Button size="lg" className="w-full" onClick={next}>
            Continue
          </Button>
        )}
      </div>
    </div>
  );
}

function OptionCard({ selected, onClick, title, detail }: { selected: boolean; onClick: () => void; title: string; detail: string }) {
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
