"use client";
import { useMemo, useState } from "react";
import { ResultCta } from "@/components/site/result-cta";
import { ACTIVITY_INFO, calculateTargets, type ActivityLevel, type Goal, type Sex } from "@/lib/nutrition/targets";

const GOALS: Array<{ value: Goal; label: string }> = [
  { value: "lose", label: "Lose weight" },
  { value: "maintain", label: "Maintain" },
  { value: "gain_muscle", label: "Build muscle" },
];

const field = "h-12 w-full rounded-2xl border border-[#d6e6fd] bg-white px-4 text-base text-[#0a1b4d] outline-none transition focus:border-[#0066f5] focus:ring-4 focus:ring-[#0066f5]/15";
const label = "mb-1.5 block text-sm font-semibold text-[#0a1b4d]";

/** Free calorie and macro calculator. Uses the same formula as the app's targets. Runs entirely in the browser. */
export function CalorieCalculator() {
  const [units, setUnits] = useState<"imperial" | "metric">("imperial");
  const [sex, setSex] = useState<Sex>("female");
  const [age, setAge] = useState("30");
  const [ft, setFt] = useState("5");
  const [inch, setInch] = useState("6");
  const [cm, setCm] = useState("168");
  const [lb, setLb] = useState("160");
  const [kg, setKg] = useState("72");
  const [activity, setActivity] = useState<ActivityLevel>("light");
  const [goal, setGoal] = useState<Goal>("maintain");

  const result = useMemo(() => {
    const heightCm = units === "imperial" ? (Number(ft) * 12 + Number(inch)) * 2.54 : Number(cm);
    const weightKg = units === "imperial" ? Number(lb) * 0.45359237 : Number(kg);
    return calculateTargets({ sex, ageYears: Number(age) || null, heightCm: heightCm || null, weightKg: weightKg || null, activity, goal });
  }, [units, sex, age, ft, inch, cm, lb, kg, activity, goal]);

  return (
    <div className="grid gap-6 lg:grid-cols-[1.1fr_1fr]">
      <form className="space-y-5 rounded-[28px] border border-[#e2e8f2] bg-white p-6 sm:p-8" onSubmit={(e) => e.preventDefault()}>
        <Toggle value={units} onChange={setUnits} options={[["imperial", "US units"], ["metric", "Metric"]]} />
        <div>
          <span className={label}>Sex (for the formula)</span>
          <Toggle value={sex} onChange={setSex} options={[["female", "Female"], ["male", "Male"]]} />
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label htmlFor="cc-age" className={label}>
              Age
            </label>
            <input id="cc-age" className={field} inputMode="numeric" value={age} onChange={(e) => setAge(e.target.value)} />
          </div>
          {units === "imperial" ? (
            <div>
              <span className={label}>Height</span>
              <div className="grid grid-cols-2 gap-2">
                <input aria-label="Feet" className={field} inputMode="numeric" value={ft} onChange={(e) => setFt(e.target.value)} placeholder="ft" />
                <input aria-label="Inches" className={field} inputMode="numeric" value={inch} onChange={(e) => setInch(e.target.value)} placeholder="in" />
              </div>
            </div>
          ) : (
            <div>
              <label htmlFor="cc-cm" className={label}>
                Height (cm)
              </label>
              <input id="cc-cm" className={field} inputMode="numeric" value={cm} onChange={(e) => setCm(e.target.value)} />
            </div>
          )}
        </div>
        <div>
          <label htmlFor="cc-w" className={label}>
            Weight ({units === "imperial" ? "lb" : "kg"})
          </label>
          <input id="cc-w" className={field} inputMode="decimal" value={units === "imperial" ? lb : kg} onChange={(e) => (units === "imperial" ? setLb : setKg)(e.target.value)} />
        </div>
        <div>
          <label htmlFor="cc-act" className={label}>
            Activity
          </label>
          <select id="cc-act" className={field} value={activity} onChange={(e) => setActivity(e.target.value as ActivityLevel)}>
            {(Object.keys(ACTIVITY_INFO) as ActivityLevel[]).map((a) => (
              <option key={a} value={a}>
                {ACTIVITY_INFO[a].label}: {ACTIVITY_INFO[a].detail}
              </option>
            ))}
          </select>
        </div>
        <div>
          <span className={label}>Goal</span>
          <Toggle value={goal} onChange={setGoal} options={GOALS.map((g) => [g.value, g.label])} />
        </div>
      </form>

      <div className="brand-gradient relative overflow-hidden rounded-[28px] p-6 text-white sm:p-8" aria-live="polite">
        {result.ok ? (
          <>
            <p className="text-sm font-semibold uppercase tracking-[0.12em] text-white/70">Estimated daily target</p>
            <p className="mt-2 flex items-baseline gap-2">
              <span className="font-display text-6xl font-extrabold">{result.targets.calories.toLocaleString()}</span>
              <span className="text-lg text-white/80">calories</span>
            </p>
            <div className="mt-6 grid grid-cols-3 gap-3">
              {[
                ["Protein", result.targets.protein_g],
                ["Carbs", result.targets.carbs_g],
                ["Fat", result.targets.fat_g],
              ].map(([l, v]) => (
                <div key={l} className="rounded-2xl bg-white/12 p-3 text-center ring-1 ring-white/20">
                  <p className="font-display text-2xl font-bold">{v}g</p>
                  <p className="text-sm text-white/75">{l}</p>
                </div>
              ))}
            </div>
            <dl className="mt-6 space-y-1.5 text-[15px] text-white/85">
              <div className="flex justify-between">
                <dt>Resting energy (BMR)</dt>
                <dd className="font-semibold">{result.bmr.toLocaleString()} cal</dd>
              </div>
              <div className="flex justify-between">
                <dt>Maintenance (TDEE)</dt>
                <dd className="font-semibold">{result.tdee.toLocaleString()} cal</dd>
              </div>
            </dl>
            {result.notes.map((n) => (
              <p key={n} className="mt-4 rounded-2xl bg-white/12 px-4 py-3 text-sm">
                {n}
              </p>
            ))}
            <ResultCta headline={`Hit ${result.targets.calories.toLocaleString()} calories a day without the math.`} campaign="calorie-calculator" />
          </>
        ) : (
          <div className="flex h-full flex-col justify-center">
            <p className="font-display text-2xl font-bold">
              {result.reason === "under_18" ? "This calculator is for adults 18 and older." : result.reason === "out_of_range" ? "Check your numbers." : "Fill in your details to see your target."}
            </p>
            <p className="mt-3 text-white/80">{result.reason === "under_18" ? "Calorie targets for teens should come from a doctor or registered dietitian." : "Age, height and weight are all needed."}</p>
          </div>
        )}
        <p className="mt-8 text-[13px] leading-relaxed text-white/70">An estimate from the Mifflin–St Jeor equation and a standard activity multiplier, not medical advice. Needs vary from person to person. Talk to a doctor or registered dietitian before changing your diet, especially if you are pregnant, nursing, have a medical condition or take medication.</p>
      </div>
    </div>
  );
}

function Toggle<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: Array<[T, string]> | string[][] }) {
  return (
    <div role="radiogroup" className="flex rounded-2xl bg-[#eef4fe] p-1">
      {(options as Array<[T, string]>).map(([v, l]) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)} className={`h-10 flex-1 rounded-xl text-sm font-semibold transition ${value === v ? "bg-white text-[#0a1b4d] shadow-sm" : "text-[#4a5878]"}`}>
          {l}
        </button>
      ))}
    </div>
  );
}
