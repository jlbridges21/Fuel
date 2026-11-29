"use client";
import { addDays, format } from "date-fns";
import { Bandage, BatteryLow, CalendarClock, CalendarX2, ChevronRight, Coffee, Flag, HeartPulse, MessageCircleQuestion, Palmtree, Target, Thermometer } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { RunSubHeader } from "@/components/run/header";
import { Chip, ErrorCard, SafetyBox } from "@/components/run/settings-fields";
import { Button, Card, cn, Field, Input, Section, Segmented, Select, Textarea } from "@/components/ui/primitives";
import { api, errorMessage, haptic } from "@/lib/client/api";
import { useRefreshRun, useRunProfile, useUnits } from "@/lib/client/run";
import { formatDistance } from "@/lib/run/units";

type Kind = "injury" | "pain" | "illness" | "fatigue" | "vacation" | "break";

interface PreviewSummary {
  sessions: number;
  cancelled: number;
  suspended: number;
  eased: number;
  kmBefore: number;
  kmAfter: number;
}
interface PreviewResponse {
  preview: PreviewSummary;
  title: string;
  reason: string;
  guidance: string | null;
}
interface OtherResponse {
  suggestion: null | { workflow: string; urgent: boolean; start_date: string | null; end_date: string | null; summary: string };
  urgent?: string | null;
  note?: string;
}

interface FormState {
  start: string;
  end: string;
  mode: "none" | "easy" | "easy_long" | "reduced" | "full";
  maxMin: number | null;
  days: number;
  level: "reduced" | "easy_long" | "short_easy" | "no_running";
  returnSpeed: "slow" | "balanced" | "quick";
  notes: string;
  until: string;
  cleared: boolean;
}

const WORKFLOWS: Record<Kind, { title: string; icon: typeof Bandage; intro: string }> = {
  injury: { title: "I'm injured", icon: Bandage, intro: "Demanding training will be paused while you recover. When you're ready, Fuel Run rebuilds gradually rather than jumping back to your previous load." },
  pain: { title: "I'm experiencing pain", icon: HeartPulse, intro: "Niggles happen. Fuel Run will keep things easier for a while so the area can settle." },
  illness: { title: "I'm sick", icon: Thermometer, intro: "Rest is part of training. Fuel Run will lighten things while you recover and ease you back in." },
  fatigue: { title: "I'm unusually fatigued", icon: BatteryLow, intro: "Feeling flat is useful information. A little extra recovery now usually pays off later." },
  vacation: { title: "I'm going on vacation", icon: Palmtree, intro: "Tell Fuel Run how much you'd like to train while you're away — anything from a full break to your normal schedule." },
  break: { title: "I need a break", icon: Coffee, intro: "Taking time off is fine. Your plan will be paused, and the first days back are eased based on how long you were away." },
};

const LINK_OPTIONS: Array<{ title: string; subtitle: string; href: string; icon: typeof Bandage }> = [
  { title: "My schedule changed", subtitle: "Update the days and time you have", href: "/run/profile/settings#schedule", icon: CalendarClock },
  { title: "My race date changed", subtitle: "Edit your race and rebuild around it", href: "/run/races", icon: Flag },
  { title: "My goal changed", subtitle: "Create a new plan for a new goal", href: "/run/onboarding?new=1", icon: Target },
];

const WORKFLOW_FROM_AI: Record<string, Kind | "schedule" | "missed" | "race_date" | "goal" | "none"> = { injury: "injury", pain: "pain", illness: "illness", fatigue: "fatigue", vacation: "vacation", break: "break", schedule: "schedule", missed: "missed", race_date: "race_date", goal: "goal", none: "none" };
const SPEED_TEXT = { slow: "Extra-gradual return over more days.", balanced: "A steady return — the usual choice.", quick: "Back to normal sooner, if you're feeling good." };

function iso(d: Date) {
  return format(d, "yyyy-MM-dd");
}

function bodyFor(kind: Kind, f: FormState): Record<string, unknown> {
  if (kind === "vacation") return { kind, start: f.start, end: f.end, mode: f.mode, maxMin: f.mode === "none" ? null : f.maxMin };
  if (kind === "injury") return { kind, until: f.until || null, cleared: f.cleared, notes: f.notes.trim() || null };
  if (kind === "break") return { kind, until: f.until || null };
  return { kind, days: f.days, level: f.level, returnSpeed: f.returnSpeed, notes: kind === "fatigue" ? null : f.notes.trim() || null };
}

function OptionCard({ icon: Icon, title, subtitle, onClick, href }: { icon: typeof Bandage; title: string; subtitle?: string; onClick?: () => void; href?: string }) {
  const inner = (
    <>
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-primary-soft text-primary dark:text-primary-bright">
        <Icon className="h-5 w-5" aria-hidden />
      </span>
      <span className="min-w-0 flex-1 text-left">
        <span className="block text-[15px] font-semibold">{title}</span>
        {subtitle && <span className="block text-xs text-fg-muted">{subtitle}</span>}
      </span>
      <ChevronRight className="h-4 w-4 text-fg-subtle" aria-hidden />
    </>
  );
  const cls = "flex w-full items-center gap-3 rounded-[var(--radius-card)] border border-line bg-card p-3 shadow-[var(--shadow)] transition hover:bg-muted/60 active:scale-[0.99]";
  return href ? (
    <Link href={href} className={cls}>
      {inner}
    </Link>
  ) : (
    <button type="button" onClick={onClick} className={cls}>
      {inner}
    </button>
  );
}

export default function RunAdjustPage() {
  const profile = useRunProfile();
  const units = useUnits();
  const refresh = useRefreshRun();
  const router = useRouter();
  const today = profile.data?.today ?? iso(new Date());

  const [kind, setKind] = useState<Kind | null>(null);
  const [form, setForm] = useState<FormState>(() => ({ start: today, end: iso(addDays(new Date(), 7)), mode: "easy", maxMin: null, days: 3, level: "easy_long", returnSpeed: "balanced", notes: "", until: "", cleared: false }));
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [busy, setBusy] = useState<null | "preview" | "apply" | "missed" | "other">(null);
  const [applied, setApplied] = useState<null | { title: string; reason: string; guidance: string | null; sessions: number }>(null);
  const [otherText, setOtherText] = useState("");
  const [other, setOther] = useState<OtherResponse | null>(null);
  const [missedResult, setMissedResult] = useState<string | null>(null);

  const set = (patch: Partial<FormState>) => {
    setForm((f) => ({ ...f, ...patch }));
    setPreview(null);
  };

  const open = (k: Kind, patch: Partial<FormState> = {}) => {
    setKind(k);
    setPreview(null);
    setApplied(null);
    if (Object.keys(patch).length) setForm((f) => ({ ...f, ...patch }));
    window.scrollTo({ top: 0 });
  };
  const back = () => {
    setKind(null);
    setPreview(null);
    setApplied(null);
  };

  const validate = (k: Kind): string | null => {
    if (k === "vacation") {
      if (!form.start || !form.end) return "Choose your travel dates.";
      if (form.end < form.start) return "The end date is before the start date.";
      if (form.end < today) return "Those dates are in the past.";
      if (form.maxMin !== null && (form.maxMin < 10 || form.maxMin > 300)) return "Max minutes per day should be between 10 and 300.";
    }
    if ((k === "injury" || k === "break") && form.until && form.until < today) return "The date should be today or later.";
    return null;
  };

  const runPreview = async () => {
    if (!kind) return;
    const err = validate(kind);
    if (err) return void toast.error(err);
    setBusy("preview");
    try {
      setPreview(await api<PreviewResponse>("/api/run/changed", { method: "POST", json: { ...bodyFor(kind, form), preview: true } }));
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setBusy(null);
  };

  const apply = async () => {
    if (!kind) return;
    setBusy("apply");
    try {
      const r = await api<{ applied: PreviewSummary; title: string; reason: string; guidance: string | null }>("/api/run/changed", { method: "POST", json: bodyFor(kind, form) });
      haptic("success");
      refresh();
      setApplied({ title: r.title, reason: r.reason, guidance: r.guidance, sessions: r.applied.sessions });
      setPreview(null);
      toast.success(r.applied.sessions ? "Your plan has been updated" : "Noted — nothing in your plan needed to change", { action: { label: "History", onClick: () => router.push("/run/history") } });
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setBusy(null);
  };

  const runMissed = async () => {
    setBusy("missed");
    setMissedResult(null);
    try {
      const r = await api<{ applied: number; proposed: number }>("/api/run/changed", { method: "POST", json: { kind: "missed" } });
      refresh();
      const msg =
        r.applied || r.proposed
          ? [r.applied ? `${r.applied} adjustment${r.applied === 1 ? "" : "s"} applied` : null, r.proposed ? `${r.proposed} suggestion${r.proposed === 1 ? "" : "s"} waiting for your approval` : null].filter(Boolean).join(" and ") + "."
          : "Your plan still fits — no changes needed. Just pick up with the next scheduled run.";
      setMissedResult(msg);
      toast.success(r.applied || r.proposed ? "Plan reviewed" : "No changes needed");
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setBusy(null);
  };

  const askOther = async () => {
    if (otherText.trim().length < 3) return void toast.error("Tell us a little more.");
    setBusy("other");
    setOther(null);
    try {
      setOther(await api<OtherResponse>("/api/run/changed", { method: "POST", json: { kind: "other", text: otherText.trim() } }));
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setBusy(null);
  };

  const noPlan = profile.data && !profile.data.plan;

  // ------------------------------------------------------------------ workflow view
  if (kind) {
    const w = WORKFLOWS[kind];
    const Icon = w.icon;
    const medical = kind === "injury" || kind === "pain" || kind === "illness";
    return (
      <div className="mx-auto max-w-xl pb-8">
        <RunSubHeader title={w.title} subtitle="Something changed" right={<Button variant="ghost" size="sm" onClick={back}>All options</Button>} />
        <div className="space-y-4 px-4 pt-2">
          <Card className="flex gap-3 p-4">
            <Icon className="mt-0.5 h-5 w-5 shrink-0 text-primary dark:text-primary-bright" aria-hidden />
            <p className="text-sm text-fg-muted">{w.intro}</p>
          </Card>
          {medical && <SafetyBox />}

          {applied ? (
            <Card className="space-y-3 p-4">
              <h2 className="font-semibold">{applied.title || "Plan updated"}</h2>
              <p className="text-sm text-fg-muted">{applied.reason}</p>
              {applied.guidance && <p className="rounded-xl bg-muted p-3 text-xs text-fg-muted">{applied.guidance}</p>}
              <p className="text-sm">{applied.sessions ? `${applied.sessions} session${applied.sessions === 1 ? "" : "s"} changed. You can undo this from your plan history.` : "No upcoming sessions needed changing."}</p>
              <div className="flex flex-wrap gap-2">
                <Link href="/run/history">
                  <Button size="sm" variant="secondary">
                    View in history
                  </Button>
                </Link>
                <Link href="/run">
                  <Button size="sm">Back to today</Button>
                </Link>
              </div>
            </Card>
          ) : (
            <Card className="space-y-4 p-4">
              {kind === "vacation" && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Leaving" htmlFor="v-start">
                      <Input id="v-start" type="date" min={today} value={form.start} onChange={(e) => set({ start: e.target.value })} />
                    </Field>
                    <Field label="Back" htmlFor="v-end">
                      <Input id="v-end" type="date" min={form.start || today} value={form.end} onChange={(e) => set({ end: e.target.value })} />
                    </Field>
                  </div>
                  <Field label="Training while away" htmlFor="v-mode">
                    <Select id="v-mode" value={form.mode} onChange={(e) => set({ mode: e.target.value as FormState["mode"] })}>
                      <option value="none">No running — a proper break</option>
                      <option value="easy">Easy runs only</option>
                      <option value="easy_long">Easy runs plus my long run</option>
                      <option value="reduced">A lighter version of my schedule</option>
                      <option value="full">My normal schedule</option>
                    </Select>
                  </Field>
                  {form.mode !== "none" && (
                    <Field label="Max minutes per day (optional)" htmlFor="v-max" hint="Sessions are shortened to fit.">
                      <Input id="v-max" type="number" inputMode="numeric" min={10} max={300} placeholder="No limit" value={form.maxMin ?? ""} onChange={(e) => set({ maxMin: e.target.value === "" ? null : Math.round(Number(e.target.value)) })} />
                    </Field>
                  )}
                </>
              )}

              {(kind === "illness" || kind === "fatigue" || kind === "pain") && (
                <>
                  <Field label={`For the next ${form.days} day${form.days === 1 ? "" : "s"}`} htmlFor="nf-days">
                    <input id="nf-days" type="range" min={1} max={21} value={form.days} onChange={(e) => set({ days: Number(e.target.value) })} className="w-full accent-[var(--color-primary)]" />
                    <div className="flex justify-between text-[11px] text-fg-subtle">
                      <span>1 day</span>
                      <span>3 weeks</span>
                    </div>
                  </Field>
                  <Field label="What feels right">
                    <div className="flex flex-wrap gap-2">
                      {(
                        [
                          ["reduced", "Lighter running"],
                          ["easy_long", "Easy runs, keep the long run"],
                          ["short_easy", "Short easy runs only"],
                          ["no_running", "No running"],
                        ] as const
                      ).map(([v, label]) => (
                        <Chip key={v} selected={form.level === v} onClick={() => set({ level: v })}>
                          {label}
                        </Chip>
                      ))}
                    </div>
                  </Field>
                  <Field label="Coming back" hint={SPEED_TEXT[form.returnSpeed]}>
                    <Segmented size="sm" value={form.returnSpeed} onChange={(returnSpeed) => set({ returnSpeed })} options={[{ value: "slow", label: "Slowly" }, { value: "balanced", label: "Balanced" }, { value: "quick", label: "Quickly" }]} />
                  </Field>
                  {kind !== "fatigue" && (
                    <Field label="Notes (optional)" htmlFor="nf-notes" hint="Private. Saved to your running profile to help tailor your plan.">
                      <Textarea id="nf-notes" rows={2} maxLength={500} value={form.notes} onChange={(e) => set({ notes: e.target.value })} />
                    </Field>
                  )}
                </>
              )}

              {kind === "injury" && (
                <>
                  <Field label="Expected back (optional)" htmlFor="inj-until" hint="Leave empty if you're not sure — you can resume whenever you're ready.">
                    <Input id="inj-until" type="date" min={today} value={form.until} onChange={(e) => set({ until: e.target.value })} />
                  </Field>
                  <Field label="Has a healthcare professional cleared you to run?">
                    <Segmented size="sm" value={form.cleared ? "yes" : "no"} onChange={(v) => set({ cleared: v === "yes" })} options={[{ value: "no", label: "Not yet" }, { value: "yes", label: "Yes" }]} />
                  </Field>
                  <Field label="Notes (optional)" htmlFor="inj-notes" hint="Private. For example, what happened or what your physio advised.">
                    <Textarea id="inj-notes" rows={2} maxLength={500} value={form.notes} onChange={(e) => set({ notes: e.target.value })} />
                  </Field>
                </>
              )}

              {kind === "break" && (
                <Field label="Until (optional)" htmlFor="br-until" hint="Leave empty to pause until you resume yourself.">
                  <Input id="br-until" type="date" min={today} value={form.until} onChange={(e) => set({ until: e.target.value })} />
                </Field>
              )}

              {!preview && (
                <Button className="w-full" loading={busy === "preview"} onClick={runPreview}>
                  Preview changes
                </Button>
              )}
            </Card>
          )}

          {preview && !applied && (
            <Card className="space-y-3 border-primary/40 p-4" aria-live="polite">
              <div className="text-xs font-semibold uppercase tracking-wide text-fg-muted">Preview — nothing has changed yet</div>
              <h2 className="font-semibold">{preview.title}</h2>
              <p className="text-sm text-fg-muted">{preview.reason}</p>
              {preview.preview.sessions ? (
                <div className="grid grid-cols-2 gap-3 rounded-2xl bg-muted p-3 text-center">
                  <div>
                    <div className="text-lg font-bold">{preview.preview.sessions}</div>
                    <div className="text-xs text-fg-muted">sessions affected</div>
                  </div>
                  <div>
                    <div className="text-lg font-bold tabular-nums">
                      {formatDistance(preview.preview.kmBefore, units)} → {formatDistance(preview.preview.kmAfter, units)}
                    </div>
                    <div className="text-xs text-fg-muted">planned distance</div>
                  </div>
                  {(preview.preview.cancelled > 0 || preview.preview.suspended > 0 || preview.preview.eased > 0) && (
                    <p className="col-span-2 text-xs text-fg-muted">
                      {[preview.preview.eased ? `${preview.preview.eased} eased` : null, preview.preview.suspended ? `${preview.preview.suspended} paused` : null, preview.preview.cancelled ? `${preview.preview.cancelled} removed` : null].filter(Boolean).join(" · ")}
                    </p>
                  )}
                </div>
              ) : (
                <p className="rounded-2xl bg-muted p-3 text-sm text-fg-muted">No upcoming sessions need changing for these dates.</p>
              )}
              {preview.guidance && <p className="text-xs text-fg-muted">{preview.guidance}</p>}
              <div className="flex gap-2">
                <Button variant="secondary" className="flex-1" onClick={() => setPreview(null)} disabled={busy === "apply"}>
                  Cancel
                </Button>
                <Button className="flex-1" loading={busy === "apply"} onClick={apply}>
                  Apply changes
                </Button>
              </div>
              <p className="text-[11px] text-fg-subtle">You can undo this afterwards from your plan history.</p>
            </Card>
          )}
        </div>
      </div>
    );
  }

  // ------------------------------------------------------------------ option list
  const suggestion = other?.suggestion;
  const sugTarget = suggestion ? WORKFLOW_FROM_AI[suggestion.workflow] ?? "none" : null;
  const useSuggestion = () => {
    if (!suggestion || !sugTarget) return;
    if (sugTarget === "schedule" || sugTarget === "race_date" || sugTarget === "goal" || sugTarget === "none" || sugTarget === "missed") return;
    const patch: Partial<FormState> = {};
    if (sugTarget === "vacation") {
      if (suggestion.start_date) patch.start = suggestion.start_date;
      if (suggestion.end_date) patch.end = suggestion.end_date;
    }
    if ((sugTarget === "injury" || sugTarget === "break") && suggestion.end_date) patch.until = suggestion.end_date;
    open(sugTarget, patch);
  };
  const sugLabel = (t: string): ReactNode => {
    const link: Record<string, { href: string; label: string }> = {
      schedule: { href: "/run/profile/settings#schedule", label: "Update my schedule" },
      race_date: { href: "/run/races", label: "Change my race" },
      goal: { href: "/run/onboarding?new=1", label: "Create a new plan" },
    };
    if (link[t])
      return (
        <Link href={link[t].href}>
          <Button size="sm">{link[t].label}</Button>
        </Link>
      );
    if (t === "missed")
      return (
        <Button size="sm" loading={busy === "missed"} onClick={runMissed}>
          Review missed workouts
        </Button>
      );
    if (t in WORKFLOWS)
      return (
        <Button size="sm" onClick={useSuggestion}>
          Continue: {WORKFLOWS[t as Kind].title}
        </Button>
      );
    return null;
  };

  return (
    <div className="mx-auto max-w-xl pb-8">
      <RunSubHeader title="Something changed" subtitle="Adjust your plan" />
      <div className="space-y-5 px-4 pt-2">
        <p className="px-1 text-sm text-fg-muted">Life happens. Tell Fuel Run what&apos;s going on and it will adapt your plan. You&apos;ll always see a preview before anything changes.</p>

        {profile.isError && <ErrorCard message={errorMessage(profile.error)} onRetry={() => profile.refetch()} />}
        {noPlan && (
          <Card className="p-4 text-sm text-fg-muted">
            You don&apos;t have an active plan right now, so there&apos;s nothing to adjust.{" "}
            <Link href="/run/onboarding?new=1" className="font-semibold text-primary dark:text-primary-bright">
              Create a plan
            </Link>
          </Card>
        )}

        <Section title="Health">
          <div className="space-y-2">
            {(["injury", "pain", "illness", "fatigue"] as const).map((k) => (
              <OptionCard key={k} icon={WORKFLOWS[k].icon} title={WORKFLOWS[k].title} onClick={() => open(k)} />
            ))}
          </div>
        </Section>

        <Section title="Time & schedule">
          <div className="space-y-2">
            <OptionCard icon={WORKFLOWS.vacation.icon} title={WORKFLOWS.vacation.title} onClick={() => open("vacation")} />
            <OptionCard icon={WORKFLOWS.break.icon} title={WORKFLOWS.break.title} onClick={() => open("break")} />
            <OptionCard icon={CalendarX2} title="I missed several workouts" subtitle="Fuel Run checks your plan and adjusts if needed" onClick={runMissed} />
            {busy === "missed" && <p className="px-1 text-xs text-fg-muted">Checking your plan…</p>}
            {missedResult && (
              <Card className="p-3 text-sm">
                <p>{missedResult}</p>
                <Link href="/run/history" className="mt-1 inline-block text-sm font-semibold text-primary dark:text-primary-bright">
                  See plan changes
                </Link>
              </Card>
            )}
            {LINK_OPTIONS.map((o) => (
              <OptionCard key={o.href} icon={o.icon} title={o.title} subtitle={o.subtitle} href={o.href} />
            ))}
          </div>
        </Section>

        <Section title="Something else">
          <Card className="space-y-3 p-4">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <MessageCircleQuestion className="h-5 w-5 text-primary dark:text-primary-bright" aria-hidden /> Describe what changed
            </div>
            <Textarea rows={3} maxLength={600} placeholder="For example: work trip next week, only hotel treadmill" value={otherText} onChange={(e) => setOtherText(e.target.value)} aria-label="Describe what changed" />
            <Button size="sm" loading={busy === "other"} disabled={otherText.trim().length < 3} onClick={askOther}>
              Find the right option
            </Button>
            {other && (
              <div className={cn("space-y-2 rounded-2xl bg-muted p-3 text-sm")}>
                {other.urgent && <p className="font-semibold text-danger">{other.urgent}</p>}
                {suggestion && sugTarget !== "none" ? (
                  <>
                    <p>{suggestion.summary}</p>
                    {sugLabel(sugTarget ?? "none")}
                    <p className="text-[11px] text-fg-subtle">Suggested by AI — you&apos;ll still see a preview before anything changes.</p>
                  </>
                ) : (
                  <p className="text-fg-muted">{suggestion?.summary || other.note || "Choose the option above that fits best."}</p>
                )}
              </div>
            )}
          </Card>
        </Section>
      </div>
    </div>
  );
}
