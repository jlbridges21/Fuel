"use client";
import { useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { AlertTriangle, ArrowLeft, Check, ChevronRight, Info, Plus, Sparkles, Trash2, X } from "lucide-react";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Button, Card, cn, Field, Input, Select, Skeleton, Switch } from "@/components/ui/primitives";
import { api, ApiError, errorMessage } from "@/lib/client/api";
import { useMe } from "@/lib/client/hooks";
import { useRunProfile } from "@/lib/client/run";
import { ABILITY_INFO, DISTANCES, GOAL_INFO, type GoalType } from "@/lib/run/catalog";
import type { OnboardingInput } from "@/lib/run/profile";
import { WEEKDAYS, WEEKDAYS_LONG } from "@/lib/run/profile";
import { distUnit, formatDistance, formatDuration, formatPace, fromUnitDistance, parseDuration, parsePace, toUnitDistance, type Units, formatTimeDigits } from "@/lib/run/units";

type Draft = OnboardingInput;
const TODAY = () => format(new Date(), "yyyy-MM-dd");

const DEFAULT: Draft = {
  goal: "race",
  race: null,
  custom: null,
  experience: "months",
  baseline: { runsPerWeek: 3, weeklyKm: 15, longestKm: 6 },
  benchmarks: [],
  targetChoice: "recommended",
  availability: { days: [2, 4, 6, 7], longRunDay: 7, maxWeekdayMin: 60, maxWeekendMin: 120, limitedDays: [], environments: ["outdoor"] },
  preferences: { volume: "recommended", intensity: "recommended", paceBias: "recommended", method: "pace", autoAdjust: true, weeklySummary: true, nutritionLink: true, treadmillDefault: false, prefersTime: false },
  heartRate: {},
  health: { pain: "none", recentInjury: false, returning: false, cleared: "na", avoid: [] },
  strength: { mode: "none", current: 0, sessions: 0, minutes: 30, location: "home", equipment: ["none"], placement: "separate", level: 1, mobility: false, warmups: true, cooldowns: true },
  secondaryRaces: [],
  unavailable: [],
};

interface Preview {
  assessment: { ability: string; suggested: string; label: string; text: string; reasons: string[]; returning: boolean };
  fitness: { index: number | null; confidence: string; basis: { note: string } };
  feasibility: null | { status: "ok" | "caution" | "blocked"; messages: string[]; weeks: number; minWeeks: number | null; alternatives: Array<{ kind: string; date?: string; key?: string; label?: string }> };
  race: null | { km: number; label: string };
  prediction: null | { time?: number; low?: number; high?: number; confidence?: string; notes?: string[]; unsupported?: boolean; reason?: string };
  targets: null | { conservative: number; recommended: number; ambitious: number };
  plan: null | { weeks: number; peakKm: number; startKm: number; peakLongKm: number; runsPerWeek: number; qualityPerWeek: number; phases: Array<{ phase: string; from: number; to: number }>; notes: string[]; title: string };
  planError: string | null;
}

export default function OnboardingPage() {
  return (
    <Suspense fallback={<Skeleton className="m-4 h-96" />}>
      <Onboarding />
    </Suspense>
  );
}

function Onboarding() {
  const me = useMe();
  const prof = useRunProfile();
  const router = useRouter();
  const qc = useQueryClient();
  const isNew = useSearchParams().get("new") === "1";
  const units: Units = me.data?.profile.units ?? "imperial";
  const [draft, setDraft] = useState<Draft | null>(null);
  const [step, setStep] = useState(0);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [creating, setCreating] = useState(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Restore saved progress (or previous answers when building a new plan).
  useEffect(() => {
    if (draft || !prof.data) return;
    const r = prof.data.runner;
    const saved = r?.onboarding?.answers as Partial<Draft> | undefined;
    const base: Draft = { ...DEFAULT, ...(saved ?? {}) } as Draft;
    if (!saved && prof.data.recentFromFuel) {
      const f = prof.data.recentFromFuel;
      base.baseline = { ...base.baseline, runsPerWeek: Math.round(f.runsPerWeek), weeklyKm: f.weeklyKm, peakWeeklyKm: f.peakWeeklyKm, longestKm: f.longestKm, longestDate: f.longestDate, easyPace: f.easyPace, fromActivity: true };
      base.experience = "months";
    }
    if (isNew && saved) {
      base.race = null;
      base.secondaryRaces = [];
      base.startDate = null;
    }
    setDraft(base);
    if (!isNew && r?.onboarding_status === "in_progress" && typeof r.onboarding?.step === "number") setStep(r.onboarding.step);
  }, [prof.data, draft, isNew]);

  const update = useCallback((patch: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...patch } : d)), []);

  const steps = useMemo(() => (draft ? buildSteps(draft) : []), [draft]);
  const current = steps[Math.min(step, steps.length - 1)];

  // Save progress (debounced) so the user can leave and resume.
  useEffect(() => {
    if (!draft || creating) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      api("/api/run/profile", { method: "PUT", json: { onboarding: { step, answers: draft } } }).catch(() => undefined);
    }, 800);
  }, [draft, step, creating]);

  // Assessment / preview when reaching the relevant steps.
  const runPreview = useCallback(async () => {
    if (!draft) return;
    setPreviewing(true);
    try {
      setPreview(await api<Preview>("/api/run/preview", { method: "POST", json: draft }));
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setPreviewing(false);
  }, [draft]);
  useEffect(() => {
    if (current && ["assessment", "target", "review"].includes(current.key)) void runPreview();
  }, [current?.key]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!draft || !current) return <OnboardingSkeleton />;
  const total = steps.length;
  const pct = Math.round(((step + 1) / total) * 100);
  const canNext = current.valid ? current.valid(draft) : true;

  const create = async () => {
    setCreating(true);
    try {
      if (saveTimer.current) clearTimeout(saveTimer.current);
      await api("/api/run/onboarding", { method: "POST", json: draft });
      // Drop cached "not onboarded" state so Today doesn't bounce back here.
      qc.removeQueries({ queryKey: ["run"] });
      toast.success("Your plan is ready");
      router.replace("/run");
    } catch (e) {
      if (e instanceof ApiError && e.status === 422) {
        toast.error(e.message);
        setStep(steps.findIndex((s) => s.key === "target") >= 0 ? steps.findIndex((s) => s.key === "target") : step);
      } else toast.error(errorMessage(e));
    }
    setCreating(false);
  };

  const ctx: StepCtx = { draft, update, units, preview, previewing, setStep: (k: string) => setStep(Math.max(0, steps.findIndex((s) => s.key === k))), recent: prof.data?.recentFromFuel ?? null, bodyWeight: prof.data?.bodyWeight ?? null };

  return (
    <div className="mx-auto flex min-h-dvh max-w-xl flex-col">
      <header className="pt-safe sticky top-0 z-20 bg-bg/95 px-4 backdrop-blur-xl">
        <div className="flex h-14 items-center gap-2">
          <button onClick={() => (step > 0 ? setStep(step - 1) : router.push(isNew ? "/run/profile" : "/"))} className="-ml-2 flex h-10 w-10 items-center justify-center rounded-full hover:bg-muted" aria-label={step > 0 ? "Back" : "Exit"}>
            {step > 0 ? <ArrowLeft className="h-5 w-5" /> : <X className="h-5 w-5" />}
          </button>
          <Image src="/icons/run-mark.png" alt="" width={26} height={26} />
          <span className="font-extrabold tracking-tight">Fuel Run</span>
          <span className="ml-auto text-xs font-medium text-fg-muted">
            {step + 1} / {total}
          </span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Setup progress">
          <div className="h-full rounded-full bg-primary transition-[width] duration-300" style={{ width: `${pct}%` }} />
        </div>
      </header>
      <main className="flex-1 px-4 pb-32 pt-5">
        <h1 className="text-2xl font-extrabold tracking-tight">{current.title}</h1>
        {current.subtitle && <p className="mt-1 text-sm text-fg-muted">{current.subtitle}</p>}
        <div className="mt-5 fade-up" key={current.key}>
          {current.render(ctx)}
        </div>
      </main>
      <div className="pb-safe fixed inset-x-0 bottom-0 z-20 border-t border-line bg-[var(--nav-bg)] backdrop-blur-xl">
        <div className="mx-auto flex max-w-xl gap-2 px-4 py-3">
          {current.skippable && step < total - 1 && (
            <Button variant="ghost" onClick={() => setStep(step + 1)}>
              Skip
            </Button>
          )}
          {step < total - 1 ? (
            <Button className="flex-1" size="lg" disabled={!canNext} onClick={() => setStep(step + 1)}>
              Continue <ChevronRight className="h-5 w-5" />
            </Button>
          ) : (
            <Button className="flex-1" size="lg" onClick={create} loading={creating} disabled={Boolean(preview?.planError) || preview?.feasibility?.status === "blocked" || previewing}>
              Create my plan
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------- steps

interface StepCtx {
  draft: Draft;
  update: (p: Partial<Draft>) => void;
  units: Units;
  preview: Preview | null;
  previewing: boolean;
  setStep: (key: string) => void;
  recent: null | { runs: number; runsPerWeek: number; weeklyKm: number; peakWeeklyKm: number; longestKm: number; longestDate: string; easyPace: number | null; sources: string[] };
  bodyWeight: { kg: number | null } | null;
}
interface Step {
  key: string;
  title: string;
  subtitle?: string;
  skippable?: boolean;
  valid?: (d: Draft) => boolean;
  render: (c: StepCtx) => ReactNode;
}

function buildSteps(d: Draft): Step[] {
  const race = d.goal === "race";
  const all: Array<Step | false> = [
    { key: "intro", title: "Let's build your running plan", subtitle: "About 5 minutes. Fuel Run uses your answers — and any runs already in Fuel — to create a plan that adapts as you train.", render: () => <Intro /> },
    { key: "goal", title: "What's your main goal?", render: (c) => <GoalStep {...c} /> },
    race && { key: "race", title: "Tell us about your race", subtitle: "Manual entry — no race search needed.", valid: (x) => Boolean(x.race?.name && x.race.race_date && x.race.distance_km > 0 && x.race.race_date > TODAY()), render: (c) => <RaceStep {...c} /> },
    d.goal === "custom" && { key: "custom", title: "Describe your challenge", valid: (x) => Boolean(x.custom?.distanceKm || x.custom?.durationMin), render: (c) => <CustomStep {...c} /> },
    { key: "experience", title: "How much running experience do you have?", render: (c) => <ExperienceStep {...c} /> },
    { key: "consistency", title: "Your recent running", subtitle: "Over the last 4–6 weeks. Rough numbers are fine.", render: (c) => <ConsistencyStep {...c} /> },
    { key: "longest", title: "Your longest recent run", render: (c) => <LongestStep {...c} /> },
    { key: "easy", title: "Your easy running", subtitle: "Your relaxed, conversational pace.", render: (c) => <EasyStep {...c} /> },
    { key: "benchmarks", title: "Any recent race or time trial?", subtitle: "All-out efforts help set accurate paces. Easy runs don't count as benchmarks.", skippable: true, render: (c) => <BenchmarkStep {...c} /> },
    { key: "assessment", title: "Your starting point", render: (c) => <AssessmentStep {...c} /> },
    race && { key: "target", title: "Your race goal", render: (c) => <TargetStep {...c} /> },
    { key: "days", title: "Which days can you run?", subtitle: "Choose at least two. More available days doesn't mean more hard workouts.", valid: (x) => x.availability.days.length >= 2, render: (c) => <DaysStep {...c} /> },
    { key: "time", title: "Long runs & time available", render: (c) => <TimeStep {...c} /> },
    { key: "style", title: "Where and how do you like to train?", render: (c) => <StyleStep {...c} /> },
    { key: "hr", title: "Heart rate (optional)", subtitle: "Only if you know them — no max-effort test needed.", skippable: true, render: (c) => <HrStep {...c} /> },
    { key: "health", title: "Injuries & discomfort", subtitle: "Optional and private. Used only to keep training conservative — never to diagnose.", skippable: true, render: (c) => <HealthStep {...c} /> },
    { key: "strength", title: "Strength training", render: (c) => <StrengthStep {...c} /> },
    { key: "mobility", title: "Mobility & recovery", render: (c) => <MobilityStep {...c} /> },
    { key: "commitments", title: "Other races & time away", subtitle: "Tune-up races, vacations or dates you can't train.", skippable: true, render: (c) => <CommitmentsStep {...c} /> },
    { key: "prefs", title: "Training preferences", subtitle: "Recommended settings suit most runners. You can change them anytime.", render: (c) => <PrefsStep {...c} /> },
    { key: "review", title: "Your plan", render: (c) => <ReviewStep {...c} /> },
  ];
  return all.filter(Boolean) as Step[];
}

// ---------------------------------------------------------------------------------------- UI bits

function Option({ selected, onClick, title, text, icon }: { selected: boolean; onClick: () => void; title: string; text?: string; icon?: ReactNode }) {
  return (
    <button type="button" role="radio" aria-checked={selected} onClick={onClick} className={cn("flex w-full items-center gap-3 rounded-2xl border p-3.5 text-left transition active:scale-[0.99]", selected ? "border-primary bg-primary-soft/60 ring-1 ring-primary" : "border-line bg-card")}>
      {icon}
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{title}</span>
        {text && <span className="block text-sm text-fg-muted">{text}</span>}
      </span>
      <span className={cn("flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2", selected ? "border-primary bg-primary text-white" : "border-line")}>{selected && <Check className="h-3 w-3" strokeWidth={3} />}</span>
    </button>
  );
}

function ChipToggle({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} className={cn("min-h-11 rounded-full border px-4 text-sm font-semibold transition", on ? "border-primary bg-primary text-on-primary" : "border-line bg-card")}>
      {children}
    </button>
  );
}

function NumberField({ label, value, onChange, suffix, hint, step = 1, min = 0, max = 1000, id }: { label: string; value: number | null | undefined; onChange: (v: number | null) => void; suffix?: string; hint?: string; step?: number; min?: number; max?: number; id: string }) {
  const [text, setText] = useState(value === null || value === undefined ? "" : String(Math.round(value * 10) / 10));
  return (
    <Field label={label} htmlFor={id} hint={hint}>
      <div className="relative">
        <Input
          id={id}
          inputMode="decimal"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            const n = Number(e.target.value.replace(",", "."));
            onChange(e.target.value === "" ? null : Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : null);
          }}
          step={step}
        />
        {suffix && <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-sm text-fg-muted">{suffix}</span>}
      </div>
    </Field>
  );
}

function DistanceInput({ label, km, onChange, units, id, hint }: { label: string; km: number | null | undefined; onChange: (km: number | null) => void; units: Units; id: string; hint?: string }) {
  return <NumberField id={id} label={label} hint={hint} value={km === null || km === undefined ? null : toUnitDistance(km, units)} onChange={(v) => onChange(v === null ? null : fromUnitDistance(v, units))} suffix={distUnit(units)} max={units === "imperial" ? 250 : 400} />;
}

function TimeInput({ label, seconds, onChange, id, placeholder = "h:mm:ss" }: { label: string; seconds: number | null | undefined; onChange: (s: number | null) => void; id: string; placeholder?: string }) {
  const [text, setText] = useState(seconds ? formatDuration(seconds) : "");
  const parsed = parseDuration(text);
  return (
    <Field label={label} htmlFor={id} hint={text && !parsed ? "Use h:mm:ss or mm:ss" : undefined}>
      <Input id={id} inputMode="numeric" placeholder={placeholder} value={text} onChange={(e) => { const v = formatTimeDigits(e.target.value); setText(v); onChange(parseDuration(v)); }} />
    </Field>
  );
}

function Note({ children, tone = "info" }: { children: ReactNode; tone?: "info" | "warn" }) {
  return (
    <div className={cn("flex gap-2 rounded-2xl p-3 text-sm", tone === "warn" ? "bg-warning/10 text-fg" : "bg-primary-soft/50 text-fg")}>
      {tone === "warn" ? <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" /> : <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" />}
      <div>{children}</div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------- step components

function Intro() {
  return (
    <div className="space-y-4">
      <Image src="/icons/run-logo-vertical-web.png" alt="Fuel Run" width={180} height={225} className="mx-auto" priority />
      <ul className="space-y-2 text-sm">
        {["A personalised plan for a race or a running goal", "Clear workouts with pace, heart-rate and effort targets", "Adapts to how your training actually goes", "Works with your Fuel nutrition and synced activity"].map((t) => (
          <li key={t} className="flex gap-2">
            <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" /> {t}
          </li>
        ))}
      </ul>
      <p className="text-xs text-fg-muted">Your progress is saved as you go — you can leave and come back anytime.</p>
    </div>
  );
}

const GOAL_ORDER: GoalType[] = ["race", "start", "return", "speed", "endurance", "mileage", "maintain", "fitness", "custom"];
function GoalStep({ draft, update }: StepCtx) {
  return (
    <div className="space-y-2" role="radiogroup">
      {GOAL_ORDER.map((g) => (
        <Option key={g} selected={draft.goal === g} onClick={() => update({ goal: g, maintainVariant: g === "maintain" ? draft.maintainVariant ?? "maintain" : undefined })} title={GOAL_INFO[g].label} text={GOAL_INFO[g].description} />
      ))}
      {draft.goal === "maintain" && (
        <div className="mt-3 grid grid-cols-3 gap-2">
          {(["maintain", "base", "offseason"] as const).map((v) => (
            <ChipToggle key={v} on={draft.maintainVariant === v} onClick={() => update({ maintainVariant: v })}>
              {v === "maintain" ? "Maintain" : v === "base" ? "Base building" : "Off-season"}
            </ChipToggle>
          ))}
        </div>
      )}
    </div>
  );
}

function RaceStep({ draft, update, units }: StepCtx) {
  const r = draft.race ?? { name: "", race_date: "", distance_km: 21.0975, distance_key: "half", priority: "A" as const, race_effort: "race" as const };
  const set = (p: Partial<typeof r>) => update({ race: { ...r, ...p } as Draft["race"] });
  const key = r.distance_key ?? "custom";
  const ultra = (r.distance_km ?? 0) > 45;
  return (
    <div className="space-y-4">
      <Field label="Race name" htmlFor="rn">
        <Input id="rn" placeholder="e.g. City Half Marathon" maxLength={100} value={r.name} onChange={(e) => set({ name: e.target.value })} />
      </Field>
      <Field label="Race date" htmlFor="rd">
        <Input id="rd" type="date" min={TODAY()} value={r.race_date} onChange={(e) => set({ race_date: e.target.value })} />
      </Field>
      <Field label="Distance" htmlFor="rk">
        <Select id="rk" value={key} onChange={(e) => (e.target.value === "custom" ? set({ distance_key: "custom" }) : set({ distance_key: e.target.value, distance_km: DISTANCES.find((x) => x.key === e.target.value)!.km }))}>
          {DISTANCES.map((x) => (
            <option key={x.key} value={x.key}>
              {x.label}
            </option>
          ))}
          <option value="custom">Custom distance</option>
        </Select>
      </Field>
      {key === "custom" && <DistanceInput id="rcd" label="Custom distance" units={units} km={r.distance_km} onChange={(km) => set({ distance_km: km ?? 0 })} />}
      {ultra && <Note tone="warn">Ultra distances need an established running background and plenty of time. Fuel Run will check whether a responsible plan is possible and suggest alternatives if not.</Note>}
      <Field label="Terrain" htmlFor="rt">
        <Select id="rt" value={r.terrain ?? "road"} onChange={(e) => set({ terrain: e.target.value as "road" })}>
          <option value="road">Road</option>
          <option value="trail">Trail</option>
          <option value="track">Track</option>
          <option value="mixed">Mixed</option>
        </Select>
      </Field>
      <NumberField id="re" label={`Elevation gain (optional, ${units === "imperial" ? "ft" : "m"})`} value={r.elevation_gain_m === null || r.elevation_gain_m === undefined ? null : units === "imperial" ? r.elevation_gain_m / 0.3048 : r.elevation_gain_m} onChange={(v) => set({ elevation_gain_m: v === null ? null : units === "imperial" ? v * 0.3048 : v })} max={60000} />
      <Field label="Location (optional)" htmlFor="rl">
        <Input id="rl" maxLength={120} value={r.location ?? ""} onChange={(e) => set({ location: e.target.value || null })} />
      </Field>
    </div>
  );
}

function CustomStep({ draft, update, units }: StepCtx) {
  const c = draft.custom ?? {};
  const set = (p: Partial<NonNullable<Draft["custom"]>>) => update({ custom: { ...c, ...p } });
  return (
    <div className="space-y-4">
      <Field label="Name (optional)" htmlFor="cn">
        <Input id="cn" placeholder="e.g. Run 10 miles for my birthday" maxLength={100} value={c.name ?? ""} onChange={(e) => set({ name: e.target.value || null })} />
      </Field>
      <DistanceInput id="cdk" label="Target distance" units={units} km={c.distanceKm ?? null} onChange={(km) => set({ distanceKm: km })} />
      <NumberField id="cdm" label="…or target duration (minutes)" value={c.durationMin ?? null} onChange={(v) => set({ durationMin: v })} max={3000} />
      <Field label="Target date (optional)" htmlFor="cdd">
        <Input id="cdd" type="date" min={TODAY()} value={c.date ?? ""} onChange={(e) => set({ date: e.target.value || null })} />
      </Field>
    </div>
  );
}

const EXPERIENCE: Array<[Draft["experience"], string, string]> = [
  ["never", "I've never run consistently", "Starting from scratch"],
  ["recent", "I recently started running", "A few weeks of running"],
  ["months", "Running consistently for several months", ""],
  ["years", "Running consistently for 1–2 years", ""],
  ["experienced", "Experienced runner", "Several years, multiple races"],
  ["competitive", "Highly experienced / competitive", "Structured training, competitive racing"],
];
function ExperienceStep({ draft, update }: StepCtx) {
  return (
    <div className="space-y-2" role="radiogroup">
      {EXPERIENCE.map(([k, t, s]) => (
        <Option key={k} selected={draft.experience === k} onClick={() => update({ experience: k, ...(k === "never" ? { baseline: { ...draft.baseline, runsPerWeek: 0, weeklyKm: 0, longestKm: 0 } } : {}) })} title={t} text={s || undefined} />
      ))}
    </div>
  );
}

function ConsistencyStep({ draft, update, units, recent }: StepCtx) {
  const b = draft.baseline;
  const set = (p: Partial<Draft["baseline"]>) => update({ baseline: { ...b, ...p } });
  return (
    <div className="space-y-4">
      {recent && (
        <Note>
          Fuel found <b>{recent.runs} runs</b> in the last 6 weeks ({recent.sources.join(", ").replace("apple_health", "Apple Health")}): about {recent.runsPerWeek} per week and {formatDistance(recent.weeklyKm, units)} weekly. We&apos;ve filled these in — correct anything that&apos;s off.
        </Note>
      )}
      <NumberField id="rpw" label="Runs per week" value={b.runsPerWeek} onChange={(v) => set({ runsPerWeek: Math.round(v ?? 0) })} max={14} />
      <DistanceInput id="wk" label="Average weekly distance" units={units} km={b.weeklyKm} onChange={(km) => set({ weeklyKm: km ?? 0 })} />
      <DistanceInput id="pk" label="Highest recent weekly distance (optional)" units={units} km={b.peakWeeklyKm ?? null} onChange={(km) => set({ peakWeeklyKm: km })} />
      <NumberField id="cw" label="Consistent training weeks recently (optional)" value={b.consistentWeeks ?? null} onChange={(v) => set({ consistentWeeks: v === null ? null : Math.round(v) })} max={520} />
      <NumberField id="off" label="Weeks since you last ran regularly" hint="0 if you're running now. Time off makes the plan start more gently." value={b.weeksOff ?? 0} onChange={(v) => set({ weeksOff: Math.round(v ?? 0) })} max={520} />
    </div>
  );
}

function LongestStep({ draft, update, units }: StepCtx) {
  const b = draft.baseline;
  const set = (p: Partial<Draft["baseline"]>) => update({ baseline: { ...b, ...p } });
  return (
    <div className="space-y-4">
      <DistanceInput id="ld" label="Distance" units={units} km={b.longestKm} onChange={(km) => set({ longestKm: km ?? 0 })} />
      <Field label="Approximate date" htmlFor="ldt">
        <Input id="ldt" type="date" max={TODAY()} value={b.longestDate ?? ""} onChange={(e) => set({ longestDate: e.target.value || null })} />
      </Field>
      <NumberField id="lmin" label="Duration (optional, minutes)" value={b.longestMin ?? null} onChange={(v) => set({ longestMin: v })} max={3000} />
      <div>
        <div className="mb-1.5 text-[13px] font-medium text-fg-muted">How did it feel?</div>
        <div className="grid grid-cols-2 gap-2">
          {(["easy", "moderate", "hard", "very_hard"] as const).map((f) => (
            <ChipToggle key={f} on={b.longestFeel === f} onClick={() => set({ longestFeel: f })}>
              {f === "very_hard" ? "Very hard" : f[0].toUpperCase() + f.slice(1)}
            </ChipToggle>
          ))}
        </div>
      </div>
    </div>
  );
}

function EasyStep({ draft, update, units }: StepCtx) {
  const b = draft.baseline;
  const set = (p: Partial<Draft["baseline"]>) => update({ baseline: { ...b, ...p } });
  const [text, setText] = useState(b.easyPace ? formatPace(b.easyPace, units).replace(/\/(mi|km)$/, "") : "");
  const unsure = b.easyPace === null || b.easyPace === undefined;
  return (
    <div className="space-y-4">
      <Field label={`Typical easy pace (per ${distUnit(units) === "mi" ? "mile" : "km"})`} htmlFor="ep" hint={text && !parsePace(text, units) ? "Use m:ss, e.g. 10:30" : undefined}>
        <Input id="ep" inputMode="numeric" placeholder="m:ss" value={text} onChange={(e) => { setText(e.target.value); set({ easyPace: parsePace(e.target.value, units) }); }} />
      </Field>
      <button type="button" className={cn("text-sm font-semibold", unsure ? "text-primary" : "text-fg-muted")} onClick={() => { setText(""); set({ easyPace: null }); }}>
        {unsure ? "✓ I'm not sure — use effort instead" : "I'm not sure"}
      </button>
      <NumberField id="ehr" label="Typical easy-run heart rate (optional, bpm)" value={b.easyHr ?? null} onChange={(v) => set({ easyHr: v === null ? null : Math.round(v) })} min={60} max={220} />
      <div className="flex items-center justify-between rounded-2xl border border-line bg-card p-3.5">
        <span className="text-sm font-medium">I use run/walk intervals</span>
        <Switch checked={Boolean(b.runWalk)} onChange={(v) => set({ runWalk: v })} label="Run/walk" />
      </div>
      <div>
        <div className="mb-1.5 text-[13px] font-medium text-fg-muted">Can you hold a conversation on easy runs?</div>
        <div className="grid grid-cols-4 gap-2">
          {(["yes", "mostly", "no", "unsure"] as const).map((v) => (
            <ChipToggle key={v} on={b.conversational === v} onClick={() => set({ conversational: v })}>
              {v === "unsure" ? "Not sure" : v[0].toUpperCase() + v.slice(1)}
            </ChipToggle>
          ))}
        </div>
      </div>
    </div>
  );
}

const BENCH_DIST = [
  { label: "1 Mile", km: 1.609344 },
  { label: "5K", km: 5 },
  { label: "10K", km: 10 },
  { label: "Half Marathon", km: 21.0975 },
  { label: "Marathon", km: 42.195 },
];
function BenchmarkStep({ draft, update, units }: StepCtx) {
  const list = draft.benchmarks;
  const set = (i: number, p: Partial<Draft["benchmarks"][number]>) => update({ benchmarks: list.map((b, j) => (j === i ? { ...b, ...p } : b)) });
  return (
    <div className="space-y-3">
      {list.map((b, i) => (
        <Card key={i} className="space-y-3 p-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold">Result {i + 1}</span>
            <button className="rounded-full p-2 text-fg-subtle" onClick={() => update({ benchmarks: list.filter((_, j) => j !== i) })} aria-label="Remove result">
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
          <Select aria-label="Distance" value={BENCH_DIST.find((x) => Math.abs(x.km - b.distance_km) < 0.01)?.label ?? "custom"} onChange={(e) => e.target.value !== "custom" && set(i, { distance_km: BENCH_DIST.find((x) => x.label === e.target.value)!.km })}>
            {BENCH_DIST.map((x) => (
              <option key={x.label}>{x.label}</option>
            ))}
            <option value="custom">Custom distance</option>
          </Select>
          {!BENCH_DIST.some((x) => Math.abs(x.km - b.distance_km) < 0.01) && <DistanceInput id={`bd${i}`} label="Distance" units={units} km={b.distance_km} onChange={(km) => set(i, { distance_km: km ?? 1 })} />}
          <TimeInput id={`bt${i}`} label="Finish time" seconds={b.duration_s} onChange={(s) => set(i, { duration_s: s ?? 0 })} />
          <Field label="Date" htmlFor={`bdt${i}`}>
            <Input id={`bdt${i}`} type="date" max={TODAY()} value={b.performed_on} onChange={(e) => set(i, { performed_on: e.target.value })} />
          </Field>
          <Select aria-label="Effort" value={b.effort} onChange={(e) => set(i, { effort: e.target.value as "race" })}>
            <option value="race">Race (all-out)</option>
            <option value="time_trial">Time trial (all-out)</option>
            <option value="hard">Hard effort, not quite all-out</option>
            <option value="training">Ordinary training run</option>
          </Select>
          {b.effort === "training" && <p className="text-xs text-fg-muted">Training runs aren&apos;t used to estimate race fitness — but they&apos;re still helpful context.</p>}
        </Card>
      ))}
      {list.length < 3 && (
        <Button variant="secondary" className="w-full" onClick={() => update({ benchmarks: [...list, { distance_km: 5, duration_s: 0, performed_on: TODAY(), effort: "race" }] })}>
          <Plus className="h-4 w-4" /> Add a result
        </Button>
      )}
      {!list.length && <p className="text-center text-sm text-fg-muted">No recent benchmark? That&apos;s fine — workouts will start effort-based and paces will be refined as you log runs.</p>}
    </div>
  );
}

function AssessmentStep({ draft, update, preview, previewing }: StepCtx) {
  if (previewing && !preview) return <Skeleton className="h-48" />;
  if (!preview) return <p className="text-sm text-fg-muted">Couldn&apos;t load your assessment.</p>;
  const a = preview.assessment;
  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="text-xs font-semibold uppercase tracking-wide text-primary">Recommended starting level</div>
        <div className="mt-1 text-2xl font-extrabold">{a.label}</div>
        <p className="mt-1 text-sm text-fg-muted">{a.text}</p>
        <ul className="mt-3 space-y-1 text-sm">
          {a.reasons.map((r) => (
            <li key={r} className="flex gap-2">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" /> <span>Based on {r}</span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-fg-subtle">A training category to set a sensible starting point — not a judgement of you as a runner.</p>
      </Card>
      <Card className="p-4 text-sm">
        <div className="font-semibold">Pace setting</div>
        <p className="mt-1 text-fg-muted">{preview.fitness.basis.note}</p>
      </Card>
      <Field label="Not quite right? Correct it" htmlFor="ab">
        <Select id="ab" value={draft.abilityOverride ?? ""} onChange={(e) => update({ abilityOverride: (e.target.value || null) as Draft["abilityOverride"] })}>
          <option value="">Use the recommendation ({a.label})</option>
          {Object.entries(ABILITY_INFO).map(([k, v]) => (
            <option key={k} value={k}>
              {v.label}
            </option>
          ))}
        </Select>
      </Field>
    </div>
  );
}

function TargetStep({ draft, update, preview, previewing, setStep }: StepCtx) {
  if (previewing && !preview) return <Skeleton className="h-64" />;
  if (!preview) return null;
  const f = preview.feasibility;
  const p = preview.prediction;
  const t = preview.targets;
  return (
    <div className="space-y-4">
      {f && f.messages.length > 0 && (
        <Note tone={f.status === "blocked" ? "warn" : "info"}>
          {f.messages.map((m) => (
            <p key={m} className="mb-1 last:mb-0">
              {m}
            </p>
          ))}
        </Note>
      )}
      {f?.status === "blocked" && (
        <div className="space-y-2">
          <div className="text-sm font-semibold">Responsible alternatives</div>
          {f.alternatives.map((alt, i) => (
            <Button
              key={i}
              variant="secondary"
              className="w-full justify-start"
              onClick={() => {
                if (alt.kind === "later_date" && alt.date && draft.race) update({ race: { ...draft.race, race_date: alt.date } });
                else if (alt.kind === "shorter_distance" && alt.key && draft.race) update({ race: { ...draft.race, distance_key: alt.key, distance_km: DISTANCES.find((x) => x.key === alt.key)!.km } });
                else if (alt.kind === "base_first") update({ goal: "maintain", maintainVariant: "base" });
                setTimeout(() => setStep("race"), 0);
              }}
            >
              {alt.kind === "later_date" ? `Choose a later race (from ${alt.date ? format(parseISO(alt.date), "MMM d, yyyy") : ""})` : alt.kind === "shorter_distance" ? `Train for a ${alt.label} instead` : alt.kind === "base_first" ? "Start with a base-building plan" : "Completion-focused plan"}
            </Button>
          ))}
        </div>
      )}
      {f?.status !== "blocked" && (
        <>
          {p && !p.unsupported && p.time && (
            <Card className="p-4">
              <div className="text-xs font-semibold uppercase tracking-wide text-fg-muted">Current estimate · {preview.race?.label}</div>
              <div className="mt-1 text-2xl font-extrabold tabular">
                {formatDuration(p.low!)}–{formatDuration(p.high!)}
              </div>
              <p className="text-sm text-fg-muted">{p.confidence} confidence · from today&apos;s fitness, not a promise</p>
              {p.notes?.map((n) => (
                <p key={n} className="mt-1 text-xs text-fg-subtle">
                  {n}
                </p>
              ))}
            </Card>
          )}
          {p?.unsupported && <Note>{p.reason}</Note>}
          <div className="space-y-2" role="radiogroup">
            <Option selected={draft.targetChoice === "finish"} onClick={() => update({ targetChoice: "finish" })} title="Finish comfortably" text="No time goal — run by effort" />
            {t && (
              <>
                <Option selected={draft.targetChoice === "conservative"} onClick={() => update({ targetChoice: "conservative" })} title={`More conservative · ${formatDuration(t.conservative)}`} text="Close to your current fitness" />
                <Option selected={draft.targetChoice === "recommended"} onClick={() => update({ targetChoice: "recommended" })} title={`Recommended · ${formatDuration(t.recommended)}`} text="Realistic improvement with consistent training" />
                <Option selected={draft.targetChoice === "ambitious"} onClick={() => update({ targetChoice: "ambitious" })} title={`Ambitious · ${formatDuration(t.ambitious)}`} text="Possible if training goes very well" />
              </>
            )}
            <Option selected={draft.targetChoice === "custom"} onClick={() => update({ targetChoice: "custom" })} title="Custom target time" />
          </div>
          {draft.targetChoice === "custom" && draft.race && <TimeInput id="ct" label="Your target time" seconds={draft.race.target_time_s} onChange={(s) => update({ race: { ...draft.race!, target_time_s: s } })} />}
          <p className="text-xs text-fg-muted">Training paces always follow your current fitness, not your goal. Finishing a plan doesn&apos;t guarantee a specific time — race day depends on many things.</p>
        </>
      )}
    </div>
  );
}

function DaysStep({ draft, update }: StepCtx) {
  const days = draft.availability.days;
  const toggle = (d: number) => update({ availability: { ...draft.availability, days: days.includes(d) ? days.filter((x) => x !== d) : [...days, d].sort() } });
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-7 gap-1.5">
        {[1, 2, 3, 4, 5, 6, 7].map((d) => (
          <button key={d} type="button" aria-pressed={days.includes(d)} aria-label={WEEKDAYS_LONG[d]} onClick={() => toggle(d)} className={cn("flex h-14 items-center justify-center rounded-2xl border text-sm font-bold", days.includes(d) ? "border-primary bg-primary text-on-primary" : "border-line bg-card")}>
            {WEEKDAYS[d]}
          </button>
        ))}
      </div>
      <p className="text-sm text-fg-muted">{days.length} day{days.length === 1 ? "" : "s"} selected. Fuel Run decides how many of these to use based on your experience — rest days are part of the plan.</p>
    </div>
  );
}

function TimeStep({ draft, update }: StepCtx) {
  const a = draft.availability;
  const set = (p: Partial<Draft["availability"]>) => update({ availability: { ...a, ...p } });
  return (
    <div className="space-y-4">
      <Field label="Preferred long-run day" htmlFor="lrd">
        <Select id="lrd" value={a.longRunDay ?? ""} onChange={(e) => set({ longRunDay: e.target.value ? Number(e.target.value) : null })}>
          <option value="">Let Fuel Run choose</option>
          {a.days.map((d) => (
            <option key={d} value={d}>
              {WEEKDAYS_LONG[d]}
            </option>
          ))}
        </Select>
      </Field>
      <NumberField id="wd" label="Longest workout on weekdays (minutes)" value={a.maxWeekdayMin ?? 60} onChange={(v) => set({ maxWeekdayMin: v ? Math.round(v) : null })} min={15} max={600} />
      <NumberField id="we" label="Longest workout on weekends (minutes)" value={a.maxWeekendMin ?? 120} onChange={(v) => set({ maxWeekendMin: v ? Math.round(v) : null })} min={15} max={900} />
      <div>
        <div className="mb-1.5 text-[13px] font-medium text-fg-muted">Days with limited time (≈45 min max)</div>
        <div className="flex flex-wrap gap-2">
          {a.days.map((d) => (
            <ChipToggle key={d} on={(a.limitedDays ?? []).includes(d)} onClick={() => set({ limitedDays: (a.limitedDays ?? []).includes(d) ? (a.limitedDays ?? []).filter((x) => x !== d) : [...(a.limitedDays ?? []), d] })}>
              {WEEKDAYS[d]}
            </ChipToggle>
          ))}
        </div>
      </div>
    </div>
  );
}

function StyleStep({ draft, update }: StepCtx) {
  const env = draft.availability.environments ?? [];
  const toggle = (e: NonNullable<Draft["availability"]["environments"]>[number]) => update({ availability: { ...draft.availability, environments: env.includes(e) ? env.filter((x) => x !== e) : [...env, e] } });
  return (
    <div className="space-y-5">
      <div>
        <div className="mb-1.5 text-[13px] font-medium text-fg-muted">Training environment (choose any)</div>
        <div className="flex flex-wrap gap-2">
          {(["outdoor", "road", "trail", "track", "treadmill", "mixed"] as const).map((e) => (
            <ChipToggle key={e} on={env.includes(e)} onClick={() => toggle(e)}>
              {e[0].toUpperCase() + e.slice(1)}
            </ChipToggle>
          ))}
        </div>
      </div>
      <div className="space-y-2" role="radiogroup">
        <div className="text-[13px] font-medium text-fg-muted">How should workouts be prescribed?</div>
        {(
          [
            ["pace", "Pace", "Target pace ranges, with effort as backup"],
            ["hr", "Heart rate", "Heart-rate zones (set them up on the next step)"],
            ["effort", "Perceived effort", "1–10 effort with plain descriptions; time-based runs"],
            ["combined", "Combination", "Pace, heart rate and effort side by side"],
          ] as const
        ).map(([k, t, s]) => (
          <Option key={k} selected={draft.preferences.method === k} onClick={() => update({ preferences: { ...draft.preferences, method: k, treadmillDefault: env.includes("treadmill") && env.length === 1 } })} title={t} text={s} />
        ))}
      </div>
    </div>
  );
}

function HrStep({ draft, update }: StepCtx) {
  const h = draft.heartRate;
  const set = (p: Partial<Draft["heartRate"]>) => update({ heartRate: { ...h, ...p } });
  return (
    <div className="space-y-4">
      <NumberField id="hrr" label="Resting heart rate (bpm)" value={h.resting ?? null} onChange={(v) => set({ resting: v === null ? null : Math.round(v) })} min={25} max={120} />
      <NumberField id="hrm" label="Maximum heart rate (bpm)" value={h.max ?? null} onChange={(v) => set({ max: v === null ? null : Math.round(v) })} min={120} max={230} hint="Leave blank to use an age-based estimate (clearly labelled)." />
      {h.max && (
        <div className="flex items-center justify-between rounded-2xl border border-line bg-card p-3.5">
          <span className="text-sm font-medium">My max was measured (race or test)</span>
          <Switch checked={Boolean(h.maxMeasured)} onChange={(v) => set({ maxMeasured: v })} label="Measured max" />
        </div>
      )}
      <NumberField id="hrt" label="Threshold heart rate (optional, bpm)" value={h.threshold ?? null} onChange={(v) => set({ threshold: v === null ? null : Math.round(v), method: v ? "lthr" : h.method })} min={100} max={220} />
      <p className="text-xs text-fg-muted">Zones use one clearly labelled method. Never do an all-out test just for this app.</p>
    </div>
  );
}

const AVOID: Array<[Draft["health"]["avoid"][number], string]> = [
  ["hills", "Hill sessions"],
  ["speed", "Fast/interval running"],
  ["knee", "Knee-loading exercises"],
  ["back", "Back-loading exercises"],
  ["achilles", "Calf/Achilles loading"],
  ["hamstring", "Hamstring loading"],
  ["squats", "Squats"],
  ["lunges", "Lunges"],
  ["balance", "Balance exercises"],
  ["shoulder", "Shoulder exercises"],
  ["wrist", "Wrist loading"],
];
function HealthStep({ draft, update }: StepCtx) {
  const h = draft.health;
  const set = (p: Partial<Draft["health"]>) => update({ health: { ...h, ...p } });
  return (
    <div className="space-y-4">
      <div className="space-y-2" role="radiogroup">
        <div className="text-[13px] font-medium text-fg-muted">Any running-related pain right now?</div>
        <Option selected={h.pain === "none"} onClick={() => set({ pain: "none" })} title="No" />
        <Option selected={h.pain === "mild"} onClick={() => set({ pain: "mild" })} title="Mild discomfort" text="Doesn't change how I run" />
        <Option selected={h.pain === "affecting"} onClick={() => set({ pain: "affecting" })} title="Pain that affects my running" />
      </div>
      {h.pain === "affecting" && <Note tone="warn">Please get persistent or worsening pain assessed by a healthcare professional. Your plan will start very conservatively with no fast running. Seek urgent care for chest pain, fainting, severe breathlessness or inability to bear weight.</Note>}
      <div className="flex items-center justify-between rounded-2xl border border-line bg-card p-3.5">
        <span className="text-sm font-medium">I&apos;ve had a running injury recently</span>
        <Switch checked={h.recentInjury} onChange={(v) => set({ recentInjury: v })} label="Recent injury" />
      </div>
      <div className="flex items-center justify-between rounded-2xl border border-line bg-card p-3.5">
        <span className="text-sm font-medium">I&apos;m returning from an injury</span>
        <Switch checked={h.returning} onChange={(v) => set({ returning: v })} label="Returning from injury" />
      </div>
      {(h.recentInjury || h.returning) && (
        <Field label="Has a healthcare professional cleared you to run?" htmlFor="clr">
          <Select id="clr" value={h.cleared} onChange={(e) => set({ cleared: e.target.value as "yes" })}>
            <option value="na">Not applicable</option>
            <option value="yes">Yes</option>
            <option value="no">Not yet</option>
            <option value="skip">Prefer not to say</option>
          </Select>
        </Field>
      )}
      <div>
        <div className="mb-1.5 text-[13px] font-medium text-fg-muted">Anything you&apos;ve been advised to avoid?</div>
        <div className="flex flex-wrap gap-2">
          {AVOID.map(([k, l]) => (
            <ChipToggle key={k} on={h.avoid.includes(k)} onClick={() => set({ avoid: h.avoid.includes(k) ? h.avoid.filter((x) => x !== k) : [...h.avoid, k] })}>
              {l}
            </ChipToggle>
          ))}
        </div>
      </div>
    </div>
  );
}

function StrengthStep({ draft, update }: StepCtx) {
  const s = draft.strength;
  const set = (p: Partial<Draft["strength"]>) => update({ strength: { ...s, ...p } });
  return (
    <div className="space-y-4">
      <NumberField id="cur" label="Strength sessions you currently do per week" value={s.current} onChange={(v) => set({ current: Math.round(v ?? 0) })} max={7} />
      <div className="space-y-2" role="radiogroup">
        <Option selected={s.mode === "fuel"} onClick={() => set({ mode: "fuel", sessions: s.sessions || 2 })} title="Follow Fuel Run strength sessions" text="Running-specific, scheduled around key runs" />
        <Option selected={s.mode === "own"} onClick={() => set({ mode: "own", sessions: 0 })} title="Follow my existing routine" text="Log it so Fuel Run can account for the extra load" />
        <Option selected={s.mode === "combined"} onClick={() => set({ mode: "combined", sessions: s.sessions || 1 })} title="A combination" text="One Fuel Run session alongside your routine" />
        <Option selected={s.mode === "none"} onClick={() => set({ mode: "none", sessions: 0 })} title="No strength programming" />
      </div>
      {(s.mode === "fuel" || s.mode === "combined") && (
        <>
          <NumberField id="ss" label="Fuel Run sessions per week (1–3)" value={s.sessions} onChange={(v) => set({ sessions: Math.min(3, Math.max(1, Math.round(v ?? 1))) })} min={1} max={3} />
          <NumberField id="sm" label="Session length (minutes)" value={s.minutes} onChange={(v) => set({ minutes: Math.min(90, Math.max(15, Math.round(v ?? 30))) })} min={15} max={90} />
          <div className="grid grid-cols-2 gap-2">
            <ChipToggle on={s.location === "home"} onClick={() => set({ location: "home" })}>
              Home
            </ChipToggle>
            <ChipToggle on={s.location === "gym"} onClick={() => set({ location: "gym" })}>
              Gym
            </ChipToggle>
          </div>
          <div>
            <div className="mb-1.5 text-[13px] font-medium text-fg-muted">Equipment</div>
            <div className="flex flex-wrap gap-2">
              {(["none", "dumbbells", "bands", "kettlebell", "bench", "box", "barbell", "machines", "pullup_bar"] as const).map((e) => (
                <ChipToggle key={e} on={s.equipment.includes(e)} onClick={() => set({ equipment: s.equipment.includes(e) ? s.equipment.filter((x) => x !== e) : [...s.equipment, e] })}>
                  {e === "none" ? "Bodyweight" : e === "pullup_bar" ? "Pull-up bar" : e[0].toUpperCase() + e.slice(1)}
                </ChipToggle>
              ))}
            </div>
          </div>
          <Field label="Strength experience" htmlFor="sl">
            <Select id="sl" value={s.level} onChange={(e) => set({ level: Number(e.target.value) as 1 })}>
              <option value={1}>Beginner</option>
              <option value={2}>Intermediate</option>
              <option value={3}>Experienced</option>
            </Select>
          </Field>
          <Field label="Scheduling" htmlFor="sp">
            <Select id="sp" value={s.placement} onChange={(e) => set({ placement: e.target.value as "separate" })}>
              <option value="separate">Separate days (easy/rest days)</option>
              <option value="combined">Same day as hard runs (after the run)</option>
            </Select>
          </Field>
        </>
      )}
    </div>
  );
}

function MobilityStep({ draft, update }: StepCtx) {
  const s = draft.strength;
  const set = (p: Partial<Draft["strength"]>) => update({ strength: { ...s, ...p } });
  const row = (label: string, on: boolean, k: "warmups" | "cooldowns" | "mobility") => (
    <div className="flex items-center justify-between rounded-2xl border border-line bg-card p-3.5">
      <span className="text-sm font-medium">{label}</span>
      <Switch checked={on} onChange={(v) => set({ [k]: v } as Partial<Draft["strength"]>)} label={label} />
    </div>
  );
  return (
    <div className="space-y-2">
      {row("Dynamic warm-up routines before runs", s.warmups, "warmups")}
      {row("Post-run cool-downs and stretches", s.cooldowns, "cooldowns")}
      {row("Scheduled mobility & recovery sessions on rest days", s.mobility, "mobility")}
      <p className="pt-2 text-xs text-fg-muted">Mobility routines are general — not rehabilitation for an injury.</p>
    </div>
  );
}

function CommitmentsStep({ draft, update, units }: StepCtx) {
  const races = draft.secondaryRaces;
  const away = draft.unavailable;
  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <div className="text-sm font-semibold">Tune-up or secondary races</div>
        {races.map((r, i) => (
          <Card key={i} className="space-y-2 p-3">
            <div className="flex gap-2">
              <Input aria-label="Race name" placeholder="Race name" value={r.name} onChange={(e) => update({ secondaryRaces: races.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} />
              <button className="rounded-full p-2 text-fg-subtle" onClick={() => update({ secondaryRaces: races.filter((_, j) => j !== i) })} aria-label="Remove race">
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
            <Input aria-label="Race date" type="date" min={TODAY()} value={r.race_date} onChange={(e) => update({ secondaryRaces: races.map((x, j) => (j === i ? { ...x, race_date: e.target.value } : x)) })} />
            <Select aria-label="Distance" value={DISTANCES.find((d) => Math.abs(d.km - r.distance_km) < 0.01)?.key ?? "5k"} onChange={(e) => update({ secondaryRaces: races.map((x, j) => (j === i ? { ...x, distance_km: DISTANCES.find((d) => d.key === e.target.value)!.km, distance_key: e.target.value } : x)) })}>
              {DISTANCES.slice(0, 8).map((d) => (
                <option key={d.key} value={d.key}>
                  {d.label}
                </option>
              ))}
            </Select>
            <div className="grid grid-cols-2 gap-2">
              <Select aria-label="Priority" value={r.priority} onChange={(e) => update({ secondaryRaces: races.map((x, j) => (j === i ? { ...x, priority: e.target.value as "B" } : x)) })}>
                <option value="B">B — important</option>
                <option value="C">C — training race</option>
              </Select>
              <Select aria-label="Effort" value={r.race_effort} onChange={(e) => update({ secondaryRaces: races.map((x, j) => (j === i ? { ...x, race_effort: e.target.value as "race" } : x)) })}>
                <option value="race">All-out</option>
                <option value="controlled">Controlled</option>
                <option value="training">Training run</option>
              </Select>
            </div>
          </Card>
        ))}
        <Button variant="secondary" className="w-full" onClick={() => update({ secondaryRaces: [...races, { name: "", race_date: "", distance_km: 10, distance_key: "10k", priority: "B", race_effort: "race" }] })}>
          <Plus className="h-4 w-4" /> Add a race
        </Button>
      </div>
      <div className="space-y-2">
        <div className="text-sm font-semibold">Vacations, breaks or busy dates</div>
        {away.map((u, i) => (
          <Card key={i} className="flex items-center gap-2 p-3">
            <Input aria-label="From" type="date" value={u.start} onChange={(e) => update({ unavailable: away.map((x, j) => (j === i ? { ...x, start: e.target.value } : x)) })} />
            <span className="text-fg-muted">–</span>
            <Input aria-label="To" type="date" min={u.start} value={u.end} onChange={(e) => update({ unavailable: away.map((x, j) => (j === i ? { ...x, end: e.target.value } : x)) })} />
            <button className="rounded-full p-2 text-fg-subtle" onClick={() => update({ unavailable: away.filter((_, j) => j !== i) })} aria-label="Remove dates">
              <Trash2 className="h-4 w-4" />
            </button>
          </Card>
        ))}
        <Button variant="secondary" className="w-full" onClick={() => update({ unavailable: [...away, { start: TODAY(), end: TODAY() }] })}>
          <Plus className="h-4 w-4" /> Add dates
        </Button>
        <p className="text-xs text-fg-muted">For trips where you can still run a little, use &ldquo;Something changed → Vacation&rdquo; later. Units: {units === "imperial" ? "miles" : "kilometres"}.</p>
      </div>
    </div>
  );
}

function PrefsStep({ draft, update }: StepCtx) {
  const p = draft.preferences;
  const set = (x: Partial<Draft["preferences"]>) => update({ preferences: { ...p, ...x } });
  const seg = (label: string, k: "volume" | "intensity" | "paceBias", text: string) => (
    <div>
      <div className="mb-1 text-[13px] font-medium text-fg-muted">{label}</div>
      <div className="grid grid-cols-3 gap-1.5 rounded-2xl bg-muted p-1" role="radiogroup">
        {(["conservative", "recommended", "challenging"] as const).map((v) => (
          <button key={v} type="button" role="radio" aria-checked={p[k] === v} onClick={() => set({ [k]: v } as Partial<Draft["preferences"]>)} className={cn("h-10 rounded-xl text-[13px] font-semibold", p[k] === v ? "bg-card shadow-sm" : "text-fg-muted")}>
            {v === "conservative" ? "Conservative" : v === "recommended" ? "Recommended" : "Challenging"}
          </button>
        ))}
      </div>
      <p className="mt-1 text-xs text-fg-subtle">{text}</p>
    </div>
  );
  const toggle = (label: string, text: string, k: "autoAdjust" | "weeklySummary" | "nutritionLink") => (
    <div className="flex items-center gap-3 rounded-2xl border border-line bg-card p-3.5">
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium">{label}</div>
        <div className="text-xs text-fg-muted">{text}</div>
      </div>
      <Switch checked={p[k]} onChange={(v) => set({ [k]: v } as Partial<Draft["preferences"]>)} label={label} />
    </div>
  );
  return (
    <div className="space-y-4">
      {seg("Training volume", "volume", "How much weekly running the plan builds to.")}
      {seg("Workout intensity", "intensity", "How many hard sessions most weeks.")}
      {seg("Pace targets", "paceBias", "Slightly gentler or firmer pace ranges (within safe limits).")}
      {toggle("Apply small adjustments automatically", "Major changes always ask first, and everything can be undone.", "autoAdjust")}
      {toggle("Weekly training summary", "A short review each week.", "weeklySummary")}
      {toggle("Use planned runs in Fuel nutrition", "Uses Fuel's existing activity settings — nothing changes if your calorie adjustments are off.", "nutritionLink")}
      <NumberField id="dw" label="Plan length override (weeks, optional)" hint="Leave blank to let Fuel Run calculate it." value={p.durationWeeks ?? null} onChange={(v) => set({ durationWeeks: v ? Math.round(v) : null })} min={3} max={52} />
    </div>
  );
}

function ReviewStep({ preview, previewing, units, setStep }: StepCtx) {
  if (previewing && !preview) return <Skeleton className="h-64" />;
  if (!preview) return null;
  if (preview.feasibility?.status === "blocked")
    return (
      <Note tone="warn">
        {preview.feasibility.messages.join(" ")}{" "}
        <button className="font-semibold underline" onClick={() => setStep("target")}>
          See alternatives
        </button>
      </Note>
    );
  if (preview.planError) return <Note tone="warn">{preview.planError}</Note>;
  const pl = preview.plan!;
  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-primary">
          <Sparkles className="h-4 w-4" /> {pl.title}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
          <Stat label="Length" value={`${pl.weeks} weeks`} />
          <Stat label="Runs per week" value={String(pl.runsPerWeek)} />
          <Stat label="Starting volume" value={formatDistance(pl.startKm, units)} />
          <Stat label="Peak volume" value={formatDistance(pl.peakKm, units)} />
          <Stat label="Longest run" value={formatDistance(pl.peakLongKm, units)} />
          <Stat label="Quality sessions" value={pl.qualityPerWeek ? `Up to ${pl.qualityPerWeek}/week` : "Light only"} />
        </div>
        <div className="mt-4 flex h-2.5 gap-px overflow-hidden rounded-full" aria-label="Training phases">
          {pl.phases.map((ph) => (
            <span key={ph.from} className={cn("h-full", ph.phase === "base" ? "bg-wk-easy" : ph.phase === "build" ? "bg-wk-long" : ph.phase === "specific" || ph.phase === "peak" ? "bg-wk-tempo" : ph.phase === "race" ? "bg-wk-race" : "bg-wk-recovery")} style={{ width: `${((ph.to - ph.from + 1) / pl.weeks) * 100}%` }} title={ph.phase} />
          ))}
        </div>
        <div className="mt-1.5 flex flex-wrap gap-x-3 text-xs text-fg-muted">
          {pl.phases.map((ph) => (
            <span key={ph.from}>
              {ph.phase[0].toUpperCase() + ph.phase.slice(1)} {ph.from === ph.to ? `wk ${ph.from}` : `wks ${ph.from}–${ph.to}`}
            </span>
          ))}
        </div>
      </Card>
      {pl.notes.map((n) => (
        <Note key={n}>{n}</Note>
      ))}
      <p className="text-xs text-fg-muted">Every workout is generated and checked by Fuel Run&apos;s training rules. Future weeks will adapt to how your training goes.</p>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-xs text-fg-muted">{label}</div>
      <div className="font-bold">{value}</div>
    </div>
  );
}

function OnboardingSkeleton() {
  return (
    <div className="mx-auto max-w-xl space-y-4 p-4 pt-16">
      <Skeleton className="h-8 w-2/3" />
      <Skeleton className="h-20" />
      <Skeleton className="h-20" />
      <Skeleton className="h-20" />
    </div>
  );
}
