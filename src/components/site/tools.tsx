"use client";
import { useMemo, useState } from "react";
import { ResultCta } from "@/components/site/result-cta";
import { ACTIVITY_INFO, ACTIVITY_MULTIPLIER, mifflinStJeor, type ActivityLevel, type Sex } from "@/lib/nutrition/targets";

/* Free calculators for /tools. All run in the browser; nothing is sent anywhere. */

const field = "h-12 w-full rounded-2xl border border-[#d6e6fd] bg-white px-4 text-base text-[#0a1b4d] outline-none transition focus:border-[#0066f5] focus:ring-4 focus:ring-[#0066f5]/15";
const label = "mb-1.5 block text-sm font-semibold text-[#0a1b4d]";
const card = "space-y-5 rounded-[28px] border border-[#e2e8f2] bg-white p-6 sm:p-8";
const result = "brand-gradient relative overflow-hidden rounded-[28px] p-6 text-white sm:p-8";
const LB = 0.45359237;
const fmt = (n: number) => Math.round(n).toLocaleString();

function Toggle<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: Array<[T, string]> }) {
  return (
    <div role="radiogroup" className="flex rounded-2xl bg-[#eef4fe] p-1">
      {options.map(([v, l]) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)} className={`h-10 flex-1 rounded-xl px-2 text-sm font-semibold transition ${value === v ? "bg-white text-[#0a1b4d] shadow-sm" : "text-[#4a5878]"}`}>
          {l}
        </button>
      ))}
    </div>
  );
}

/** Shared body inputs: units, sex, age, height, weight. */
function useBody() {
  const [units, setUnits] = useState<"imperial" | "metric">("imperial");
  const [sex, setSex] = useState<Sex>("female");
  const [age, setAge] = useState("30");
  const [ft, setFt] = useState("5");
  const [inch, setInch] = useState("6");
  const [cm, setCm] = useState("168");
  const [w, setW] = useState("160");
  const heightCm = units === "imperial" ? (Number(ft) * 12 + Number(inch)) * 2.54 : Number(cm);
  const weightKg = units === "imperial" ? Number(w) * LB : Number(w);
  const ageN = Number(age);
  const valid = ageN >= 18 && ageN <= 110 && heightCm >= 100 && heightCm <= 250 && weightKg >= 30 && weightKg <= 350;
  const fields = (
    <>
      <Toggle
        value={units}
        onChange={(u) => {
          if (u !== units) setW(String(Math.round(u === "metric" ? Number(w) * LB : Number(w) / LB)));
          setUnits(u);
        }}
        options={[
          ["imperial", "US units"],
          ["metric", "Metric"],
        ]}
      />
      <div>
        <span className={label}>Sex (for the formula)</span>
        <Toggle
          value={sex}
          onChange={setSex}
          options={[
            ["female", "Female"],
            ["male", "Male"],
          ]}
        />
      </div>
      <div className="grid grid-cols-2 gap-4">
        <div>
          <label htmlFor="t-age" className={label}>
            Age
          </label>
          <input id="t-age" className={field} inputMode="numeric" value={age} onChange={(e) => setAge(e.target.value)} />
        </div>
        {units === "imperial" ? (
          <div>
            <span className={label}>Height</span>
            <div className="grid grid-cols-2 gap-2">
              <input aria-label="Feet" className={field} inputMode="numeric" value={ft} onChange={(e) => setFt(e.target.value)} />
              <input aria-label="Inches" className={field} inputMode="numeric" value={inch} onChange={(e) => setInch(e.target.value)} />
            </div>
          </div>
        ) : (
          <div>
            <label htmlFor="t-cm" className={label}>
              Height (cm)
            </label>
            <input id="t-cm" className={field} inputMode="numeric" value={cm} onChange={(e) => setCm(e.target.value)} />
          </div>
        )}
      </div>
      <div>
        <label htmlFor="t-w" className={label}>
          Weight ({units === "imperial" ? "lb" : "kg"})
        </label>
        <input id="t-w" className={field} inputMode="decimal" value={w} onChange={(e) => setW(e.target.value)} />
      </div>
    </>
  );
  return { units, sex, ageN, heightCm, weightKg, valid, fields, ageInvalid: ageN > 0 && ageN < 18 };
}

function ActivitySelect({ value, onChange }: { value: ActivityLevel; onChange: (a: ActivityLevel) => void }) {
  return (
    <div>
      <label htmlFor="t-act" className={label}>
        Activity
      </label>
      <select id="t-act" className={field} value={value} onChange={(e) => onChange(e.target.value as ActivityLevel)}>
        {(Object.keys(ACTIVITY_INFO) as ActivityLevel[]).map((a) => (
          <option key={a} value={a}>
            {ACTIVITY_INFO[a].label}: {ACTIVITY_INFO[a].detail}
          </option>
        ))}
      </select>
    </div>
  );
}

function Invalid({ under18 }: { under18: boolean }) {
  return (
    <div className="flex h-full flex-col justify-center">
      <p className="font-display text-2xl font-bold">{under18 ? "This calculator is for adults 18 and older." : "Check your numbers."}</p>
      <p className="mt-3 text-white/80">{under18 ? "Energy needs for teens should come from a doctor or registered dietitian." : "Age, height and weight are all needed."}</p>
    </div>
  );
}

const FINE_PRINT = "An estimate, not medical advice. Needs vary from person to person. Talk to a doctor or registered dietitian before changing your diet, especially if you are pregnant, nursing, have a medical condition or take medication.";

export function TdeeCalculator() {
  const b = useBody();
  const [activity, setActivity] = useState<ActivityLevel>("light");
  const bmr = b.valid ? mifflinStJeor(b.sex, b.weightKg, b.heightCm, b.ageN) : 0;
  return (
    <div className="grid gap-6 lg:grid-cols-[1.1fr_1fr]">
      <form className={card} onSubmit={(e) => e.preventDefault()}>
        {b.fields}
        <ActivitySelect value={activity} onChange={setActivity} />
      </form>
      <div className={result} aria-live="polite">
        {b.valid ? (
          <>
            <p className="text-sm font-semibold uppercase tracking-[0.12em] text-white/70">Estimated maintenance (TDEE)</p>
            <p className="mt-2 flex items-baseline gap-2">
              <span className="font-display text-6xl font-extrabold">{fmt(bmr * ACTIVITY_MULTIPLIER[activity])}</span>
              <span className="text-lg text-white/80">calories/day</span>
            </p>
            <p className="mt-2 text-white/80">BMR (at rest): {fmt(bmr)} calories</p>
            <table className="mt-6 w-full text-[15px]">
              <tbody>
                {(Object.keys(ACTIVITY_MULTIPLIER) as ActivityLevel[]).map((a) => (
                  <tr key={a} className={a === activity ? "font-bold" : "text-white/75"}>
                    <td className="py-1">{ACTIVITY_INFO[a].label}</td>
                    <td className="py-1 text-right tabular-nums">{fmt(bmr * ACTIVITY_MULTIPLIER[a])}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <ResultCta headline={`See how close you eat to ${fmt(bmr * ACTIVITY_MULTIPLIER[activity])} calories, from a photo.`} campaign="tdee-calculator" />
          </>
        ) : (
          <Invalid under18={b.ageInvalid} />
        )}
        <p className="mt-8 text-[13px] leading-relaxed text-white/70">Mifflin–St Jeor equation × a standard activity multiplier. {FINE_PRINT}</p>
      </div>
    </div>
  );
}

const PROTEIN_GOALS = {
  general: { label: "General health", range: [0.8, 1.0], note: "The RDA of 0.8 g/kg covers basic needs for most healthy adults." },
  active: { label: "Active / endurance", range: [1.2, 1.6], note: "A range often cited for regular exercisers and endurance athletes." },
  muscle: { label: "Build muscle", range: [1.6, 2.2], note: "A range commonly cited for people lifting to build muscle." },
  cut: { label: "Lose fat, keep muscle", range: [1.8, 2.2], note: "Many lifters keep protein toward the top of the range during a deficit." },
} as const;
type ProteinGoal = keyof typeof PROTEIN_GOALS;

export function ProteinCalculator() {
  const [units, setUnits] = useState<"imperial" | "metric">("imperial");
  const [w, setW] = useState("160");
  const [goal, setGoal] = useState<ProteinGoal>("active");
  const [meals, setMeals] = useState("4");
  const kg = units === "imperial" ? Number(w) * LB : Number(w);
  const g = PROTEIN_GOALS[goal];
  const valid = kg >= 30 && kg <= 350;
  const lo = kg * g.range[0];
  const hi = kg * g.range[1];
  const m = Math.max(1, Math.min(8, Number(meals) || 4));
  return (
    <div className="grid gap-6 lg:grid-cols-[1.1fr_1fr]">
      <form className={card} onSubmit={(e) => e.preventDefault()}>
        <Toggle
          value={units}
          onChange={(u) => {
            if (u !== units) setW(String(Math.round(u === "metric" ? Number(w) * LB : Number(w) / LB)));
            setUnits(u);
          }}
          options={[
            ["imperial", "US units"],
            ["metric", "Metric"],
          ]}
        />
        <div>
          <label htmlFor="p-w" className={label}>
            Body weight ({units === "imperial" ? "lb" : "kg"})
          </label>
          <input id="p-w" className={field} inputMode="decimal" value={w} onChange={(e) => setW(e.target.value)} />
        </div>
        <div>
          <span className={label}>Goal</span>
          <div className="grid grid-cols-2 gap-2">
            {(Object.keys(PROTEIN_GOALS) as ProteinGoal[]).map((k) => (
              <button key={k} type="button" aria-pressed={goal === k} onClick={() => setGoal(k)} className={`h-12 rounded-2xl text-sm font-semibold transition ${goal === k ? "bg-[#0a1b4d] text-white" : "bg-[#eef4fe] text-[#0a1b4d] hover:bg-[#d6e6fd]"}`}>
                {PROTEIN_GOALS[k].label}
              </button>
            ))}
          </div>
        </div>
        <div>
          <label htmlFor="p-m" className={label}>
            Meals and snacks per day
          </label>
          <input id="p-m" className={field} inputMode="numeric" value={meals} onChange={(e) => setMeals(e.target.value)} />
        </div>
      </form>
      <div className={result} aria-live="polite">
        {valid ? (
          <>
            <p className="text-sm font-semibold uppercase tracking-[0.12em] text-white/70">Daily protein range</p>
            <p className="mt-2 flex items-baseline gap-2">
              <span className="font-display text-6xl font-extrabold">
                {fmt(lo)}–{fmt(hi)}
              </span>
              <span className="text-lg text-white/80">g/day</span>
            </p>
            <p className="mt-3 text-white/85">{g.note}</p>
            <div className="mt-6 grid grid-cols-2 gap-3">
              <div className="rounded-2xl bg-white/12 p-4 ring-1 ring-white/20">
                <p className="font-display text-2xl font-bold">
                  {fmt(lo / m)}–{fmt(hi / m)} g
                </p>
                <p className="text-sm text-white/75">per meal, over {m}</p>
              </div>
              <div className="rounded-2xl bg-white/12 p-4 ring-1 ring-white/20">
                <p className="font-display text-2xl font-bold">
                  {g.range[0]}–{g.range[1]}
                </p>
                <p className="text-sm text-white/75">g per kg body weight</p>
              </div>
            </div>
            <ResultCta headline={`Hit ${fmt(lo)}–${fmt(hi)} g of protein a day without the math.`} campaign="protein-calculator" />
          </>
        ) : (
          <Invalid under18={false} />
        )}
        <p className="mt-8 text-[13px] leading-relaxed text-white/70">People with kidney disease or other conditions may need different amounts. {FINE_PRINT}</p>
      </div>
    </div>
  );
}

const PACES = [
  ["0.5", "0.5 lb/wk"],
  ["1", "1 lb/wk"],
  ["1.5", "1.5 lb/wk"],
  ["2", "2 lb/wk"],
] as Array<[string, string]>;

export function DeficitCalculator() {
  const b = useBody();
  const [activity, setActivity] = useState<ActivityLevel>("light");
  const [goalW, setGoalW] = useState("145");
  const [pace, setPace] = useState("1");
  const out = useMemo(() => {
    if (!b.valid) return null;
    const bmr = mifflinStJeor(b.sex, b.weightKg, b.heightCm, b.ageN);
    const tdee = bmr * ACTIVITY_MULTIPLIER[activity];
    const currentLb = b.weightKg / LB;
    const targetLb = b.units === "imperial" ? Number(goalW) : Number(goalW) / LB;
    // Cap the pace at 1% of body weight a week, a commonly cited upper bound.
    const wanted = Number(pace);
    const lbPerWeek = Math.min(wanted, currentLb * 0.01);
    const deficit = (lbPerWeek * 3500) / 7;
    const floor = b.sex === "female" ? 1200 : 1500;
    const raw = tdee - deficit;
    const calories = Math.max(raw, floor);
    const actualPace = ((tdee - calories) * 7) / 3500;
    const toLose = currentLb - targetLb;
    const weeks = toLose > 0 && actualPace > 0 ? Math.ceil(toLose / actualPace) : 0;
    return { tdee, calories, deficit: tdee - calories, capped: lbPerWeek < wanted, floored: raw < floor, floor, weeks, toLose, actualPace };
  }, [b.valid, b.sex, b.weightKg, b.heightCm, b.ageN, b.units, activity, goalW, pace]);
  const unit = b.units === "imperial" ? "lb" : "kg";
  return (
    <div className="grid gap-6 lg:grid-cols-[1.1fr_1fr]">
      <form className={card} onSubmit={(e) => e.preventDefault()}>
        {b.fields}
        <ActivitySelect value={activity} onChange={setActivity} />
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label htmlFor="d-goal" className={label}>
              Goal weight ({unit})
            </label>
            <input id="d-goal" className={field} inputMode="decimal" value={goalW} onChange={(e) => setGoalW(e.target.value)} />
          </div>
          <div>
            <label htmlFor="d-pace" className={label}>
              Pace
            </label>
            <select id="d-pace" className={field} value={pace} onChange={(e) => setPace(e.target.value)}>
              {PACES.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </div>
        </div>
      </form>
      <div className={result} aria-live="polite">
        {out ? (
          <>
            <p className="text-sm font-semibold uppercase tracking-[0.12em] text-white/70">Estimated daily calories</p>
            <p className="mt-2 flex items-baseline gap-2">
              <span className="font-display text-6xl font-extrabold">{fmt(out.calories)}</span>
              <span className="text-lg text-white/80">calories/day</span>
            </p>
            <dl className="mt-6 space-y-1.5 text-[15px] text-white/85">
              <div className="flex justify-between">
                <dt>Maintenance (TDEE)</dt>
                <dd className="font-semibold">{fmt(out.tdee)} cal</dd>
              </div>
              <div className="flex justify-between">
                <dt>Daily deficit</dt>
                <dd className="font-semibold">{fmt(out.deficit)} cal</dd>
              </div>
              <div className="flex justify-between">
                <dt>Approximate pace</dt>
                <dd className="font-semibold">{out.actualPace.toFixed(1)} lb/week</dd>
              </div>
              {out.toLose > 0 && (
                <div className="flex justify-between">
                  <dt>Rough time to goal</dt>
                  <dd className="font-semibold">
                    {out.weeks} weeks{out.weeks > 8 ? ` (~${Math.round(out.weeks / 4.35)} months)` : ""}
                  </dd>
                </div>
              )}
            </dl>
            {out.toLose <= 0 && <p className="mt-4 rounded-2xl bg-white/12 px-4 py-3 text-sm">Your goal weight is at or above your current weight. Try the maintenance or muscle-building calculators instead.</p>}
            {out.capped && <p className="mt-4 rounded-2xl bg-white/12 px-4 py-3 text-sm">We capped the pace at about 1% of your body weight per week, a commonly cited upper limit.</p>}
            {out.floored && <p className="mt-4 rounded-2xl bg-white/12 px-4 py-3 text-sm">We won&apos;t suggest less than {out.floor.toLocaleString()} calories a day. Going lower should be supervised by a professional.</p>}
            <ResultCta headline={`Stay near ${fmt(out.calories)} calories a day without the math.`} campaign="calorie-deficit-calculator" />
          </>
        ) : (
          <Invalid under18={b.ageInvalid} />
        )}
        <p className="mt-8 text-[13px] leading-relaxed text-white/70">Uses the rough rule that a pound of body weight is about 3,500 calories. Real loss is rarely linear and usually slows over time. {FINE_PRINT}</p>
      </div>
    </div>
  );
}
