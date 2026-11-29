"use client";
import { ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { RunSubHeader } from "@/components/run/header";
import { Chip, ChipGroup, ErrorCard, NumberField, PageSkeleton, ReplanBanner, SettingsCard, SwitchRow } from "@/components/run/settings-fields";
import { RunEmpty } from "@/components/run/ui";
import { Button, Card, Field, Segmented, Select, Switch, Textarea } from "@/components/ui/primitives";
import { api, errorMessage, haptic } from "@/lib/client/api";
import { useRefreshRun, useRunProfile, type RunProfileResponse } from "@/lib/client/run";
import { ABILITY_INFO } from "@/lib/run/catalog";
import { HR_METHOD_LABEL } from "@/lib/run/intensity";
import { availabilitySchema, DEFAULT_PREFS, healthNotesSchema, heartRateSchema, preferencesSchema, strengthSchema, WEEKDAYS, WEEKDAYS_LONG, type HealthNotes, type RunPreferences, type StrengthSettings } from "@/lib/run/profile";

type SectionKey = "schedule" | "preferences" | "heart-rate" | "strength" | "limitations" | "category";
type Suggest = { section: SectionKey; kind: "plan" | "paces" } | null;
type Runner = NonNullable<RunProfileResponse["runner"]>;
type Preset = "conservative" | "recommended" | "challenging";

const DAY_OPTIONS = [1, 2, 3, 4, 5, 6, 7].map((d) => ({ value: d, label: WEEKDAYS[d] }));
const PRESETS: Array<{ value: Preset; label: string }> = [
  { value: "conservative", label: "Conservative" },
  { value: "recommended", label: "Recommended" },
  { value: "challenging", label: "Challenging" },
];
const PRESET_TEXT: Record<"volume" | "intensity" | "paceBias", Record<Preset, string>> = {
  volume: {
    conservative: "Slower mileage increases and more recovery weeks.",
    recommended: "Gradual, sustainable mileage growth for your category.",
    challenging: "Builds mileage a little faster, still with recovery weeks.",
  },
  intensity: {
    conservative: "Fewer and gentler quality sessions; mostly easy running.",
    recommended: "A balanced amount of faster work for your goal.",
    challenging: "More structured quality work, when recovery allows.",
  },
  paceBias: {
    conservative: "Target paces lean slower — easier to hit on tired days.",
    recommended: "Paces set straight from your current fitness estimate.",
    challenging: "Paces lean slightly faster — best if your fitness is improving.",
  },
};
const AVOID: Array<{ value: HealthNotes["avoid"][number]; label: string }> = [
  { value: "hills", label: "Hills" },
  { value: "speed", label: "Fast running" },
  { value: "knee", label: "Knee load" },
  { value: "back", label: "Back load" },
  { value: "achilles", label: "Achilles / calf load" },
  { value: "hamstring", label: "Hamstring load" },
  { value: "shoulder", label: "Shoulder load" },
  { value: "wrist", label: "Wrist load" },
  { value: "balance", label: "Balance work" },
  { value: "squats", label: "Squats" },
  { value: "lunges", label: "Lunges" },
];
const EQUIPMENT: Array<{ value: StrengthSettings["equipment"][number]; label: string }> = [
  { value: "none", label: "No equipment" },
  { value: "dumbbells", label: "Dumbbells" },
  { value: "bands", label: "Bands" },
  { value: "kettlebell", label: "Kettlebell" },
  { value: "barbell", label: "Barbell" },
  { value: "bench", label: "Bench" },
  { value: "box", label: "Box / step" },
  { value: "machines", label: "Machines" },
  { value: "pullup_bar", label: "Pull-up bar" },
];

/** Local form state for one section + save via PUT /api/run/profile. */
function useSection<T>(initial: T, section: SectionKey, onSuggest: (s: Suggest) => void, toBody: (v: T) => Record<string, unknown> | string) {
  const refresh = useRefreshRun();
  const [value, setValue] = useState<T>(initial);
  const [saved, setSaved] = useState<string>(() => JSON.stringify(initial));
  const [saving, setSaving] = useState(false);
  const dirty = JSON.stringify(value) !== saved;
  const set = (patch: Partial<T>) => setValue((v) => ({ ...v, ...patch }));
  const save = async () => {
    const body = toBody(value);
    if (typeof body === "string") return void toast.error(body);
    setSaving(true);
    try {
      const r = await api<{ replanSuggested?: boolean; paceUpdateSuggested?: boolean }>("/api/run/profile", { method: "PUT", json: body });
      setSaved(JSON.stringify(value));
      haptic("success");
      refresh();
      toast.success("Saved");
      if (r.replanSuggested) onSuggest({ section, kind: "plan" });
      else if (r.paceUpdateSuggested) onSuggest({ section, kind: "paces" });
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setSaving(false);
  };
  return { value, set, dirty, saving, save };
}

const firstIssue = (r: { success: boolean; error?: { issues: Array<{ path: PropertyKey[]; message: string }> } }, what: string) =>
  r.success ? null : `${what}: ${r.error?.issues[0] ? `${r.error.issues[0].path.join(".")} ${r.error.issues[0].message}`.trim() : "invalid value"}`;

export default function RunSettingsPage() {
  const q = useRunProfile();
  const [suggest, setSuggest] = useState<Suggest>(null);

  // Scroll to #section once the forms exist (the content loads asynchronously).
  const loaded = Boolean(q.data?.runner);
  useEffect(() => {
    if (!loaded) return;
    const id = window.location.hash.slice(1);
    if (id) document.getElementById(id)?.scrollIntoView({ block: "start" });
  }, [loaded]);

  return (
    <div className="mx-auto max-w-xl pb-8">
      <RunSubHeader title="Training settings" back="/run/profile" />
      <div className="space-y-6 px-4 pt-2">
        {q.isPending ? (
          <PageSkeleton rows={5} />
        ) : q.isError ? (
          <ErrorCard message={errorMessage(q.error)} onRetry={() => q.refetch()} />
        ) : !q.data.runner ? (
          <Card>
            <RunEmpty
              title="No running profile yet"
              body="Set up Fuel Run first, then fine-tune your training here."
              action={
                <Link href="/run/onboarding">
                  <Button>Get started</Button>
                </Link>
              }
            />
          </Card>
        ) : (
          <SettingsForms runner={q.data.runner} suggest={suggest} onSuggest={setSuggest} />
        )}
      </div>
    </div>
  );
}

function SettingsForms({ runner, suggest, onSuggest }: { runner: Runner; suggest: Suggest; onSuggest: (s: Suggest) => void }) {
  const banner = (s: SectionKey): ReactNode => (suggest?.section === s ? <ReplanBanner kind={suggest.kind} onDone={() => onSuggest(null)} /> : null);
  const prefs: RunPreferences = { ...DEFAULT_PREFS, ...runner.preferences };
  const strengthDefaults = strengthSchema.parse({});
  const healthDefaults = healthNotesSchema.parse({});

  // ---------------------------------------------------------------- schedule
  const a = runner.availability ?? {};
  const schedule = useSection(
    { days: a.days ?? [], longRunDay: a.longRunDay ?? null, maxWeekdayMin: a.maxWeekdayMin ?? null, maxWeekendMin: a.maxWeekendMin ?? null, limitedDays: a.limitedDays ?? [] },
    "schedule",
    onSuggest,
    (v) => {
      if (v.days.length < 2) return "Choose at least two days you can run.";
      const availability = { ...v, longRunDay: v.longRunDay && v.days.includes(v.longRunDay) ? v.longRunDay : null, limitedDays: v.limitedDays.filter((d) => v.days.includes(d)) };
      return firstIssue(availabilitySchema.partial().safeParse(availability), "Schedule") ?? { availability };
    },
  );

  // ---------------------------------------------------------------- preferences
  const preferences = useSection(
    { volume: prefs.volume, intensity: prefs.intensity, paceBias: prefs.paceBias, method: prefs.method, prefersTime: prefs.prefersTime, treadmillDefault: prefs.treadmillDefault, autoAdjust: prefs.autoAdjust, weeklySummary: prefs.weeklySummary, nutritionLink: prefs.nutritionLink },
    "preferences",
    onSuggest,
    (v) => {
      // Only send what changed, so pace-only edits don't trigger a full replan suggestion.
      const changed = Object.fromEntries(Object.entries(v).filter(([k, val]) => prefs[k as keyof RunPreferences] !== val));
      if (!Object.keys(changed).length) return "Nothing to save.";
      return firstIssue(preferencesSchema.partial().safeParse(changed), "Preferences") ?? { preferences: changed };
    },
  );

  // ---------------------------------------------------------------- heart rate
  const hr = runner.heart_rate ?? {};
  const heart = useSection(
    { method: hr.method ?? null, resting: hr.resting ?? null, max: hr.max ?? null, maxMeasured: hr.maxMeasured ?? false, threshold: hr.threshold ?? null, useCustom: Boolean(hr.custom?.length), custom: (hr.custom ?? [null, null, null, null, null]) as Array<number | null> },
    "heart-rate",
    onSuggest,
    (v) => {
      let custom: number[] | null = null;
      if (v.method === "custom" || v.useCustom) {
        if (v.custom.some((x) => x === null)) return "Enter the top of all five zones, or turn off custom zones.";
        custom = v.custom as number[];
        if (custom.some((x, i) => i > 0 && x <= custom![i - 1])) return "Each zone's top must be higher than the one before.";
      }
      if (v.method === "custom" && !custom) return "Custom zones need all five zone tops.";
      if (v.method === "lthr" && !v.threshold) return "Add your threshold heart rate for this method.";
      if (v.method === "hrr" && !v.resting) return "Add your resting heart rate for this method.";
      const heart_rate = { method: v.method, resting: v.resting, max: v.max, maxMeasured: v.max ? v.maxMeasured : false, threshold: v.threshold, custom };
      return firstIssue(heartRateSchema.safeParse(heart_rate), "Heart rate") ?? { heart_rate };
    },
  );

  // ---------------------------------------------------------------- strength
  const st = { ...strengthDefaults, ...runner.strength };
  const strength = useSection(
    { mode: st.mode, sessions: st.sessions, minutes: st.minutes, location: st.location, equipment: st.equipment, placement: st.placement, level: st.level, mobility: st.mobility, warmups: st.warmups, cooldowns: st.cooldowns },
    "strength",
    onSuggest,
    (v) => {
      const s = { ...v, equipment: v.equipment.length ? v.equipment : (["none"] as StrengthSettings["equipment"]) };
      return firstIssue(strengthSchema.partial().safeParse(s), "Strength") ?? { strength: s };
    },
  );

  // ---------------------------------------------------------------- limitations
  const hn = { ...healthDefaults, ...runner.health_notes };
  const limits = useSection({ avoid: hn.avoid, pain: hn.pain, cleared: hn.cleared, notes: hn.notes ?? "" }, "limitations", onSuggest, (v) => {
    const health_notes = { ...v, notes: v.notes.trim() || null };
    return firstIssue(healthNotesSchema.partial().safeParse(health_notes), "Limitations") ?? { health_notes };
  });

  // ---------------------------------------------------------------- category
  const category = useSection({ ability: (runner.ability ?? "") as string }, "category", onSuggest, (v) => (v.ability ? { ability: v.ability } : "Choose a runner category."));

  const s = schedule.value;
  const p = preferences.value;
  const h = heart.value;
  const g = strength.value;
  const l = limits.value;

  return (
    <>
      <Card className="p-4 text-sm text-fg-muted">
        Distances and paces use your Fuel units.{" "}
        <Link href="/profile/preferences" className="font-semibold text-primary dark:text-primary-bright">
          Change units
        </Link>
        . Saving never rebuilds your plan on its own — if a change affects it, you&apos;ll be asked first.
      </Card>

      {/* Schedule */}
      <SettingsCard id="schedule" title="Schedule" onSave={schedule.save} saving={schedule.saving} dirty={schedule.dirty}>
        <Field label="Days you can run">
          <ChipGroup label="Days you can run" options={DAY_OPTIONS} value={s.days} min={0} onChange={(days) => schedule.set({ days })} />
        </Field>
        {s.days.length < 2 && <p className="-mt-2 text-xs text-warning">Choose at least two days.</p>}
        <Field label="Long-run day" htmlFor="long-day">
          <Select id="long-day" value={s.longRunDay ?? ""} onChange={(e) => schedule.set({ longRunDay: e.target.value ? Number(e.target.value) : null })}>
            <option value="">Let Fuel Run choose</option>
            {s.days.map((d) => (
              <option key={d} value={d}>
                {WEEKDAYS_LONG[d]}
              </option>
            ))}
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Max on weekdays" htmlFor="max-wd">
            <NumberField id="max-wd" min={15} max={600} placeholder="No limit" suffix="min" value={s.maxWeekdayMin} onChange={(maxWeekdayMin) => schedule.set({ maxWeekdayMin })} />
          </Field>
          <Field label="Max on weekends" htmlFor="max-we">
            <NumberField id="max-we" min={15} max={900} placeholder="No limit" suffix="min" value={s.maxWeekendMin} onChange={(maxWeekendMin) => schedule.set({ maxWeekendMin })} />
          </Field>
        </div>
        <Field label="Days with limited time" hint="Only short, easy sessions are planned on these days.">
          <ChipGroup label="Limited days" options={DAY_OPTIONS.filter((o) => s.days.includes(o.value))} value={s.limitedDays.filter((d) => s.days.includes(d))} onChange={(limitedDays) => schedule.set({ limitedDays })} />
        </Field>
      </SettingsCard>
      {banner("schedule")}

      {/* Preferences */}
      <SettingsCard id="preferences" title="Training preferences" onSave={preferences.save} saving={preferences.saving} dirty={preferences.dirty}>
        {(["volume", "intensity", "paceBias"] as const).map((k) => (
          <Field key={k} label={k === "volume" ? "Mileage build" : k === "intensity" ? "Workout intensity" : "Pace targets"} hint={PRESET_TEXT[k][p[k]]}>
            <Segmented size="sm" value={p[k]} onChange={(v) => preferences.set({ [k]: v } as Partial<typeof p>)} options={PRESETS} />
          </Field>
        ))}
        <Field label="Primary way to guide effort" htmlFor="method" hint="Targets are shown this way first; the others stay available on each workout.">
          <Select id="method" value={p.method} onChange={(e) => preferences.set({ method: e.target.value as RunPreferences["method"] })}>
            <option value="pace">Pace</option>
            <option value="hr">Heart rate</option>
            <option value="effort">Effort (how it feels)</option>
            <option value="combined">Combined</option>
          </Select>
        </Field>
        <SwitchRow title="Prefer time-based runs" hint="Easy and long runs are set in minutes instead of distance." control={<Switch checked={p.prefersTime} onChange={(v) => preferences.set({ prefersTime: v })} label="Prefer time-based runs" />} />
        <SwitchRow title="Treadmill by default" hint="Show treadmill speeds alongside paces." control={<Switch checked={p.treadmillDefault} onChange={(v) => preferences.set({ treadmillDefault: v })} label="Treadmill by default" />} />
        <SwitchRow
          title="Auto-apply minor adjustments"
          hint="Small changes (like easing one run after a hard day) are applied automatically and can be undone. Major changes always ask you first."
          control={<Switch checked={p.autoAdjust} onChange={(v) => preferences.set({ autoAdjust: v })} label="Auto-apply minor adjustments" />}
        />
        <SwitchRow title="Weekly summaries" hint="A short review of your training week." control={<Switch checked={p.weeklySummary} onChange={(v) => preferences.set({ weeklySummary: v })} label="Weekly summaries" />} />
        <SwitchRow
          title="Link planned runs to Fuel nutrition"
          hint="Planned sessions appear in Fuel so your targets can account for training. Calories are counted once when the run is logged or synced, using your Fuel activity settings."
          control={<Switch checked={p.nutritionLink} onChange={(v) => preferences.set({ nutritionLink: v })} label="Link planned runs to Fuel nutrition" />}
        />
      </SettingsCard>
      {banner("preferences")}

      {/* Heart rate */}
      <SettingsCard
        id="heart-rate"
        title="Heart rate"
        intro="Without measured values, Fuel Run estimates zones from your age and marks them as estimated. You never need to do a maximum heart-rate test — add values only if you already know them."
        onSave={heart.save}
        saving={heart.saving}
        dirty={heart.dirty}
      >
        <Field label="Zone method" htmlFor="hr-method">
          <Select id="hr-method" value={h.method ?? ""} onChange={(e) => heart.set({ method: (e.target.value || null) as typeof h.method })}>
            <option value="">Automatic (best available)</option>
            {(Object.keys(HR_METHOD_LABEL) as Array<keyof typeof HR_METHOD_LABEL>).map((m) => (
              <option key={m} value={m}>
                {HR_METHOD_LABEL[m]}
              </option>
            ))}
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Resting" htmlFor="hr-rest">
            <NumberField id="hr-rest" min={25} max={120} placeholder="Optional" suffix="bpm" value={h.resting} onChange={(resting) => heart.set({ resting })} />
          </Field>
          <Field label="Threshold" htmlFor="hr-thr">
            <NumberField id="hr-thr" min={100} max={220} placeholder="Optional" suffix="bpm" value={h.threshold} onChange={(threshold) => heart.set({ threshold })} />
          </Field>
        </div>
        <Field label="Maximum" htmlFor="hr-max">
          <NumberField id="hr-max" min={120} max={230} placeholder="Optional" suffix="bpm" value={h.max} onChange={(max) => heart.set({ max })} />
        </Field>
        {h.max !== null && <SwitchRow title="Measured?" hint="Turn on if this came from a recent hard race or a device reading you trust. Otherwise zones stay marked as estimated." control={<Switch checked={h.maxMeasured} onChange={(v) => heart.set({ maxMeasured: v })} label="Max heart rate measured" />} />}
        <SwitchRow title="Use my own zones" hint="Enter the top of each zone, e.g. from a lab test or coach." control={<Switch checked={h.useCustom || h.method === "custom"} onChange={(v) => heart.set({ useCustom: v, method: v ? "custom" : h.method === "custom" ? null : h.method })} label="Use my own zones" />} />
        {(h.useCustom || h.method === "custom") && (
          <div className="grid grid-cols-5 gap-2">
            {h.custom.map((c, i) => (
              <Field key={i} label={`Z${i + 1} top`}>
                <NumberField ariaLabel={`Zone ${i + 1} top`} min={60} max={230} value={c} onChange={(v) => heart.set({ custom: h.custom.map((x, j) => (j === i ? v : x)) })} />
              </Field>
            ))}
          </div>
        )}
      </SettingsCard>
      {banner("heart-rate")}

      {/* Strength */}
      <SettingsCard id="strength" title="Strength & mobility" onSave={strength.save} saving={strength.saving} dirty={strength.dirty}>
        <Field label="Strength training" htmlFor="st-mode">
          <Select id="st-mode" value={g.mode} onChange={(e) => strength.set({ mode: e.target.value as StrengthSettings["mode"] })}>
            <option value="fuel">Fuel Run plans my strength sessions</option>
            <option value="own">I follow my own strength routine</option>
            <option value="combined">A mix of both</option>
            <option value="none">No strength training</option>
          </Select>
        </Field>
        {g.mode !== "none" && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Sessions per week">
                <Segmented size="sm" value={String(g.sessions)} onChange={(v) => strength.set({ sessions: Number(v) })} options={["0", "1", "2", "3"].map((v) => ({ value: v, label: v }))} />
              </Field>
              <Field label="Minutes" htmlFor="st-min">
                <NumberField id="st-min" min={15} max={90} suffix="min" value={g.minutes} onChange={(v) => strength.set({ minutes: v ?? 30 })} />
              </Field>
            </div>
            <Field label="Where">
              <Segmented size="sm" value={g.location} onChange={(location) => strength.set({ location })} options={[{ value: "home", label: "Home" }, { value: "gym", label: "Gym" }]} />
            </Field>
            <Field label="Equipment">
              <ChipGroup
                label="Equipment"
                options={EQUIPMENT}
                value={g.equipment}
                onChange={(equipment) => {
                  // "No equipment" is exclusive of the rest.
                  const added = equipment.find((e) => !g.equipment.includes(e));
                  strength.set({ equipment: added === "none" ? ["none"] : equipment.filter((e) => e !== "none" || equipment.length === 1) });
                }}
              />
            </Field>
            <Field label="Placement" hint="Combined adds strength to the end of an easy run day.">
              <Segmented size="sm" value={g.placement} onChange={(placement) => strength.set({ placement })} options={[{ value: "separate", label: "Separate days" }, { value: "combined", label: "With easy runs" }]} />
            </Field>
            <Field label="Level">
              <Segmented size="sm" value={String(g.level)} onChange={(v) => strength.set({ level: Number(v) })} options={[{ value: "1", label: "Beginner" }, { value: "2", label: "Intermediate" }, { value: "3", label: "Experienced" }]} />
            </Field>
          </>
        )}
        <SwitchRow title="Mobility sessions" hint="Short, gentle mobility routines on easy or rest days." control={<Switch checked={g.mobility} onChange={(v) => strength.set({ mobility: v })} label="Mobility sessions" />} />
        <SwitchRow title="Warm-ups" control={<Switch checked={g.warmups} onChange={(v) => strength.set({ warmups: v })} label="Warm-ups" />} />
        <SwitchRow title="Cool-downs" control={<Switch checked={g.cooldowns} onChange={(v) => strength.set({ cooldowns: v })} label="Cool-downs" />} />
      </SettingsCard>
      {banner("strength")}

      {/* Limitations */}
      <SettingsCard
        id="limitations"
        title="Limitations"
        intro="Optional and private. Tell Fuel Run what to go easy on and it will plan around it. Skip anything you'd rather not share."
        onSave={limits.save}
        saving={limits.saving}
        dirty={limits.dirty}
      >
        <Field label="Avoid or limit">
          <ChipGroup label="Avoid or limit" options={AVOID} value={l.avoid} onChange={(avoid) => limits.set({ avoid })} />
        </Field>
        <Field label="Pain right now">
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["none", "None"],
                ["mild", "Mild, not affecting running"],
                ["affecting", "Affects my running"],
                ["skip", "Prefer not to say"],
              ] as const
            ).map(([v, label]) => (
              <Chip key={v} selected={l.pain === v} onClick={() => limits.set({ pain: v })}>
                {label}
              </Chip>
            ))}
          </div>
        </Field>
        {l.pain === "affecting" && (
          <p className="-mt-2 text-xs text-fg-muted">
            If pain changes how you run, consider getting it assessed. You can also use{" "}
            <Link href="/run/adjust" className="font-semibold text-primary dark:text-primary-bright">
              Something changed
            </Link>{" "}
            to ease your plan.
          </p>
        )}
        <Field label="Cleared to train by a professional?">
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["yes", "Yes"],
                ["no", "Not yet"],
                ["na", "Not applicable"],
                ["skip", "Prefer not to say"],
              ] as const
            ).map(([v, label]) => (
              <Chip key={v} selected={l.cleared === v} onClick={() => limits.set({ cleared: v })}>
                {label}
              </Chip>
            ))}
          </div>
        </Field>
        <Field label="Notes (optional)" htmlFor="lim-notes" hint="Only used to tailor your plan. Don't include anything you wouldn't want stored.">
          <Textarea id="lim-notes" rows={3} maxLength={500} value={l.notes} onChange={(e) => limits.set({ notes: e.target.value })} />
        </Field>
      </SettingsCard>
      {banner("limitations")}

      {/* Category */}
      <SettingsCard id="category" title="Runner category" intro="Your category shapes how much and how hard Fuel Run plans. It's a training category, not a judgement — correct it if it doesn't fit." onSave={category.save} saving={category.saving} dirty={category.dirty}>
        <Field label="Category" htmlFor="ability" hint={category.value.ability ? ABILITY_INFO[category.value.ability as keyof typeof ABILITY_INFO]?.text : undefined}>
          <Select id="ability" value={category.value.ability} onChange={(e) => category.set({ ability: e.target.value })}>
            {!category.value.ability && <option value="">Choose…</option>}
            {(Object.keys(ABILITY_INFO) as Array<keyof typeof ABILITY_INFO>).map((k) => (
              <option key={k} value={k}>
                {ABILITY_INFO[k].label}
              </option>
            ))}
          </Select>
        </Field>
        {runner.assessment?.corrected && (
          <p className="flex items-center gap-1.5 text-xs text-fg-subtle">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden /> You&apos;ve set this yourself.
          </p>
        )}
      </SettingsCard>
      {banner("category")}
    </>
  );
}
