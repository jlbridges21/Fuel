"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Circle, Clock, Droplets, Flag, Moon, Pencil, Plus, RotateCcw, Sparkles, Trash2, Utensils, X } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { RunSubHeader } from "@/components/run/header";
import { EFFORT_INFO, PriorityBadge, RaceForm, type RacePayload, type RaceRow } from "@/components/run/race-form";
import { RunEmpty, WorkoutRow } from "@/components/run/ui";
import { Button, Card, cn, Field, Input, Segmented, Skeleton, Tag, Textarea } from "@/components/ui/primitives";
import { Sheet } from "@/components/ui/sheet";
import { api, errorMessage } from "@/lib/client/api";
import { useRefreshRun, useRunToday, useUnits, type RunWorkout } from "@/lib/client/run";
import type { PredictionResult } from "@/lib/run/performance";
import type { FuelingGuidance, PacingStrategy, Split } from "@/lib/run/race";
import { formatDuration, formatMinutes, formatPace, parseDuration, formatTimeDigits } from "@/lib/run/units";

interface ChecklistItem {
  id: string;
  category: string;
  label: string;
  done: boolean;
  position: number;
}
interface RacePrep {
  today: string;
  race: RaceRow & { daysUntil: number };
  prediction: PredictionResult | null;
  fitness: { index: number | null; confidence: string };
  target: number | null;
  strategy: PacingStrategy;
  strategies: Record<PacingStrategy, { label: string; text: string }>;
  splits: Split[];
  fueling: FuelingGuidance;
  timeline: Array<{ offsetMin: number; text: string }>;
  checklist: ChecklistItem[];
  taper: RunWorkout[];
  recoveryDays: number;
  briefing: string | null;
}

const STRATEGY_SHORT: Record<PacingStrategy, string> = { even: "Even", conservative: "Steady start", negative: "Negative", effort: "Effort" };
const STATUS_LABEL: Record<string, string> = { completed: "Finished", dns: "Did not start", dnf: "Did not finish", cancelled: "Cancelled" };
const num = (v: number | string | null | undefined) => (v === null || v === undefined || v === "" ? null : Number(v));
const fmtDate = (iso: string) => new Date(iso + "T12:00:00").toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });
const PHASE_LABEL: Record<string, string> = { base: "Base", build: "Build", peak: "Peak", taper: "Taper", race: "Race week", recovery: "Recovery" };

function offsetText(min: number) {
  if (min === 0) return "Start";
  return `${formatMinutes(Math.abs(min))} ${min < 0 ? "before" : "after"}`;
}

function diffText(a: number, b: number, what: string) {
  const d = Math.round(a - b);
  if (Math.abs(d) < 1) return `Right on ${what}`;
  return d < 0 ? `${formatDuration(-d)} faster than ${what}` : `${formatDuration(d)} slower than ${what}`;
}

function SectionTitle({ icon: Icon, children, right }: { icon?: typeof Flag; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="mb-2 flex items-center gap-2 px-1">
      {Icon && <Icon className="h-4 w-4 text-primary dark:text-primary-bright" aria-hidden />}
      <h2 className="flex-1 text-[13px] font-semibold uppercase tracking-wide text-fg-subtle">{children}</h2>
      {right}
    </div>
  );
}

function Bullets({ items }: { items: string[] }) {
  return (
    <ul className="space-y-1.5">
      {items.map((t, i) => (
        <li key={i} className="flex gap-2 text-sm">
          <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" aria-hidden />
          <span>{t}</span>
        </li>
      ))}
    </ul>
  );
}

export default function RacePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const units = useUnits();
  const qc = useQueryClient();
  const refreshRun = useRefreshRun();
  const key = ["run", "race", id];
  const q = useQuery({ queryKey: key, queryFn: () => api<RacePrep>(`/api/run/races/${id}`), enabled: Boolean(id), staleTime: 20_000 });
  const today = useRunToday();

  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [replanDate, setReplanDate] = useState<string | null>(null);
  const [targetText, setTargetText] = useState<string | null>(null);
  const [fuelNotes, setFuelNotes] = useState<string | null>(null);
  const [newItem, setNewItem] = useState({ category: "", label: "" });
  const [briefing, setBriefing] = useState<string | null>(null);

  const d = q.data;
  const shownBriefing = briefing ?? d?.briefing ?? null;

  const refresh = () => {
    qc.invalidateQueries({ queryKey: key });
    refreshRun();
  };

  const patch = async (body: Record<string, unknown>, label: string, success?: string) => {
    setBusy(label);
    try {
      const r = await api<{ race: RaceRow; replanNeeded?: boolean }>(`/api/run/races/${id}`, { method: "PATCH", json: body });
      refresh();
      if (success) toast.success(success);
      return r;
    } catch (e) {
      toast.error(errorMessage(e));
      return null;
    } finally {
      setBusy(null);
    }
  };

  const checklist = async (body: Record<string, unknown>, label: string) => {
    setBusy(label);
    try {
      await api("/api/run/checklist", { method: "POST", json: body });
      await qc.invalidateQueries({ queryKey: key });
      return true;
    } catch (e) {
      toast.error(errorMessage(e));
      return false;
    } finally {
      setBusy(null);
    }
  };

  const toggle = async (item: ChecklistItem) => {
    qc.setQueryData<RacePrep>(key, (old) => (old ? { ...old, checklist: old.checklist.map((c) => (c.id === item.id ? { ...c, done: !item.done } : c)) } : old));
    try {
      await api("/api/run/checklist", { method: "POST", json: { action: "toggle", id: item.id, done: !item.done } });
    } catch (e) {
      toast.error(errorMessage(e));
      qc.invalidateQueries({ queryKey: key });
    }
  };

  if (q.isLoading || !id) {
    return (
      <div className="pb-32">
        <RunSubHeader title="Race" back="/run/races" />
        <main className="mx-auto max-w-xl space-y-3 px-4 pt-2">
          <Skeleton className="h-40" />
          <Skeleton className="h-28" />
          <Skeleton className="h-64" />
        </main>
      </div>
    );
  }
  if (q.isError || !d) {
    return (
      <div className="pb-32">
        <RunSubHeader title="Race" back="/run/races" />
        <main className="mx-auto max-w-xl px-4 pt-2">
          <Card className="p-5 text-center">
            <p className="text-sm text-fg-muted">{errorMessage(q.error)}</p>
            <Button variant="outline" size="sm" className="mt-3" onClick={() => q.refetch()}>
              Try again
            </Button>
          </Card>
        </main>
      </div>
    );
  }

  const race = d.race;
  const upcoming = race.status === "upcoming";
  const raceDayPassed = race.race_date <= d.today;
  const needsResult = upcoming && raceDayPassed;
  const pred = d.prediction && !("unsupported" in d.prediction) ? d.prediction : null;
  const userTarget = num(race.target_time_s);
  const phase = today.data?.race?.id === race.id ? today.data.plan?.phase : null;
  const categories = Array.from(new Set(d.checklist.map((c) => c.category)));
  const doneCount = d.checklist.filter((c) => c.done).length;

  const saveEdit = async (payload: RacePayload) => {
    const r = await patch(payload as unknown as Record<string, unknown>, "edit");
    if (!r) return;
    setEditing(false);
    if (r.replanNeeded) {
      setReplanDate(payload.race_date);
      toast.message("Details saved. Your race date needs a plan rebuild to change.");
    } else toast.success("Race updated");
  };

  const regenerate = async () => {
    if (!replanDate) return;
    setBusy("replan");
    try {
      await api("/api/run/plan", { method: "POST", json: { action: "regenerate", race_date: replanDate, reason: "Main race date changed" } });
      setReplanDate(null);
      refresh();
      toast.success("Plan rebuilt for the new race date");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    setBusy("delete");
    try {
      await api(`/api/run/races/${id}`, { method: "DELETE" });
      refreshRun();
      toast.success("Race deleted");
      router.push("/run/races");
    } catch (e) {
      toast.error(errorMessage(e));
      setBusy(null);
    }
  };

  const loadBriefing = async (refreshIt = false) => {
    setBusy("briefing");
    try {
      const r = await api<{ briefing: string }>(`/api/run/races/${id}`, { method: "POST", json: { action: "briefing", refresh: refreshIt } });
      setBriefing(r.briefing);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const saveTarget = async () => {
    const txt = (targetText ?? "").trim();
    const v = txt ? parseDuration(txt) : null;
    if (txt && !v) return toast.error("Target time should look like 1:45:00 or 25:30.");
    const r = await patch({ target_time_s: v }, "target", v ? "Target saved" : "Target cleared — using your estimate");
    if (r) setTargetText(null);
  };

  return (
    <div className="pb-32">
      <RunSubHeader
        title={race.name}
        subtitle={race.label}
        back="/run/races"
        right={
          <Button variant="ghost" size="icon" onClick={() => setEditing(true)} aria-label="Edit race details">
            <Pencil className="h-5 w-5" />
          </Button>
        }
      />
      <main className="mx-auto max-w-xl space-y-6 px-4 pt-2">
        {/* Hero */}
        <Card className="overflow-hidden">
          <div className="bg-primary-soft px-5 py-5">
            <div className="flex items-center gap-2">
              <PriorityBadge p={race.priority} />
              <span className="text-xs font-semibold uppercase tracking-wide text-fg-muted">{race.priority === "A" ? "Main goal" : race.priority === "B" ? "Tune-up race" : "Training race"}</span>
              {phase && <Tag tone="primary">{PHASE_LABEL[phase] ?? phase} phase</Tag>}
            </div>
            {upcoming && !raceDayPassed ? (
              <p className="mt-3 text-4xl font-bold tracking-tight text-primary tabular dark:text-primary-bright">
                {race.daysUntil === 1 ? "Tomorrow" : `${race.daysUntil} days`}
              </p>
            ) : upcoming && race.daysUntil === 0 ? (
              <p className="mt-3 text-4xl font-bold tracking-tight text-primary dark:text-primary-bright">Race day</p>
            ) : (
              <p className="mt-3 text-2xl font-bold tracking-tight">{upcoming ? "Race day has passed" : (STATUS_LABEL[race.status] ?? race.status)}</p>
            )}
            <p className="mt-1 text-sm text-fg-muted">
              {race.label} · {fmtDate(race.race_date)}
              {race.location ? ` · ${race.location}` : ""}
            </p>
            {race.priority !== "A" && <p className="mt-1 text-xs text-fg-muted">Planned effort: {EFFORT_INFO[race.race_effort]?.label ?? race.race_effort}</p>}
          </div>
          <div className="grid grid-cols-2 divide-x divide-line border-t border-line">
            <div className="px-5 py-3">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">{userTarget ? "Your target" : "Working target"}</p>
              <p className="text-lg font-bold tabular">{d.target ? formatDuration(d.target) : "—"}</p>
              {!userTarget && d.target && <p className="text-[11px] text-fg-subtle">From your estimate</p>}
            </div>
            <div className="px-5 py-3">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Average pace</p>
              <p className="text-lg font-bold tabular">{d.target ? formatPace(d.target / Number(race.distance_km), units) : "—"}</p>
            </div>
          </div>
        </Card>

        {replanDate && (
          <Card className="border-warning/40 p-4">
            <div className="flex gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warning" aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">Your plan is built around this race</p>
                <p className="mt-0.5 text-sm text-fg-muted">Moving it to {fmtDate(replanDate)} means rebuilding the plan from today. Completed workouts are kept.</p>
                <div className="mt-3 flex gap-2">
                  <Button size="sm" onClick={regenerate} loading={busy === "replan"}>
                    Rebuild plan for new date
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setReplanDate(null)}>
                    Keep current date
                  </Button>
                </div>
              </div>
            </div>
          </Card>
        )}

        {/* Post-race */}
        {needsResult && <ResultForm busy={busy === "result"} onSave={async (result) => (await patch({ result }, "result", "Result saved")) !== null} />}
        {!upcoming && (
          <section>
            <SectionTitle icon={Flag}>Your result</SectionTitle>
            <Card className="space-y-3 p-5">
              {num(race.result_time_s) ? (
                <>
                  <p className="text-3xl font-bold tabular">{formatDuration(num(race.result_time_s))}</p>
                  <p className="text-sm text-fg-muted tabular">{formatPace(num(race.result_time_s)! / Number(race.distance_km), units)} average</p>
                  <div className="space-y-1 text-sm">
                    {userTarget && <p>{diffText(num(race.result_time_s)!, userTarget, "your target")}</p>}
                    {pred && <p className="text-fg-muted">{diffText(num(race.result_time_s)!, pred.time, "Fuel Run's current estimate")}</p>}
                  </div>
                </>
              ) : (
                <p className="text-lg font-semibold">{STATUS_LABEL[race.status] ?? race.status}</p>
              )}
              {race.feedback?.rating ? <p className="text-sm text-fg-muted">You rated it {race.feedback.rating}/5</p> : null}
              {race.feedback?.notes ? <p className="whitespace-pre-line text-sm text-fg-muted">{race.feedback.notes}</p> : null}
              {race.status !== "dns" && (
                <div className="rounded-2xl bg-muted p-3 text-sm">
                  <p className="font-semibold">Recovery: about {d.recoveryDays} easy days</p>
                  <p className="mt-0.5 text-fg-muted">Keep running easy or rest until your legs feel normal again — soreness, heavy legs and poor sleep are signs to wait longer. Return to hard sessions gradually.</p>
                </div>
              )}
              <Link href="/run/profile" className="inline-flex h-11 w-full items-center justify-center rounded-2xl bg-primary px-4 text-[15px] font-semibold text-on-primary">
                Plan what&apos;s next
              </Link>
            </Card>
          </section>
        )}

        {upcoming && (
          <>
            {/* Estimate */}
            <section>
              <SectionTitle>Finish-time estimate</SectionTitle>
              <Card className="space-y-3 p-5">
                {!d.prediction ? (
                  <p className="text-sm text-fg-muted">Fuel Run doesn&apos;t have enough information about your current fitness to estimate this race yet. Log some runs or add a recent race result to see an estimate.</p>
                ) : "unsupported" in d.prediction ? (
                  <p className="text-sm text-fg-muted">{d.prediction.reason}</p>
                ) : (
                  <>
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="text-2xl font-bold tabular">
                        {formatDuration(d.prediction.low)}–{formatDuration(d.prediction.high)}
                      </p>
                      <Tag tone={d.prediction.confidence === "high" ? "success" : d.prediction.confidence === "moderate" ? "primary" : "warning"}>{d.prediction.confidence} confidence</Tag>
                    </div>
                    <p className="text-xs text-fg-muted">Most likely around {formatDuration(d.prediction.time)}. Based on your recent results, weekly volume and longest runs.</p>
                    {d.prediction.notes.length > 0 && <Bullets items={d.prediction.notes} />}
                    <p className="text-xs text-fg-subtle">This is an estimate, not a promise. Weather, course, sleep, fueling and how the day goes can all move your time either way.</p>
                  </>
                )}
                <div className="border-t border-line pt-3">
                  <Field label="Your target time" htmlFor="target" hint="Leave empty to pace from the estimate.">
                    <div className="flex gap-2">
                      <Input id="target" value={targetText ?? (userTarget ? formatDuration(userTarget, { forceHours: true }) : "")} onChange={(e) => setTargetText(formatTimeDigits(e.target.value))} placeholder="h:mm:ss" inputMode="numeric" autoComplete="off" />
                      <Button onClick={saveTarget} disabled={targetText === null} loading={busy === "target"}>
                        Save
                      </Button>
                    </div>
                  </Field>
                  {pred && userTarget && userTarget < pred.low * 0.97 && <p className="mt-2 text-xs text-warning">Your target is faster than your current estimate range. Go for it if training says so — but have a backup plan for the first half.</p>}
                </div>
              </Card>
            </section>

            {/* Pacing */}
            <section>
              <SectionTitle icon={Clock}>Pacing plan</SectionTitle>
              <Card className="space-y-3 p-4">
                <Segmented<PacingStrategy> size="sm" value={d.strategy} onChange={(s) => s !== d.strategy && patch({ strategy: s }, "strategy")} options={(Object.keys(STRATEGY_SHORT) as PacingStrategy[]).map((s) => ({ value: s, label: STRATEGY_SHORT[s] }))} />
                <p className="text-sm text-fg-muted">
                  <span className="font-semibold text-fg">{d.strategies[d.strategy]?.label}.</span> {d.strategies[d.strategy]?.text}
                </p>
                {d.splits.length === 0 ? (
                  <p className="text-sm text-fg-muted">Add a target time to see your splits.</p>
                ) : (
                  <div className={cn("overflow-hidden rounded-2xl border border-line", busy === "strategy" && "opacity-60")}>
                    <table className="w-full text-sm tabular">
                      <thead className="bg-muted text-left text-[11px] uppercase tracking-wide text-fg-subtle">
                        <tr>
                          <th className="px-3 py-2 font-semibold">Split</th>
                          <th className="px-3 py-2 text-right font-semibold">Pace</th>
                          <th className="px-3 py-2 text-right font-semibold">Time</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line">
                        {d.splits.map((s) => (
                          <tr key={s.index}>
                            <td className="px-3 py-1.5">{s.label}</td>
                            <td className="px-3 py-1.5 text-right">{formatPace(s.pace, units)}</td>
                            <td className="px-3 py-1.5 text-right font-semibold">{formatDuration(s.cumulativeS)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                {d.strategy === "effort" && <p className="text-xs text-fg-subtle">On hilly courses, treat these splits as averages — run by effort and let pace move with the terrain.</p>}
              </Card>
            </section>

            {/* Fueling */}
            <section>
              <SectionTitle icon={Utensils}>Fueling &amp; hydration</SectionTitle>
              <Card className="space-y-4 p-5">
                <div>
                  <h3 className="mb-1.5 text-sm font-semibold">Before the race</h3>
                  <Bullets items={d.fueling.preRace} />
                </div>
                <div>
                  <h3 className="mb-1.5 text-sm font-semibold">During the race</h3>
                  <Bullets items={d.fueling.during} />
                </div>
                <div>
                  <h3 className="mb-1.5 flex items-center gap-1 text-sm font-semibold">
                    <Droplets className="h-4 w-4 text-primary dark:text-primary-bright" aria-hidden /> Hydration
                  </h3>
                  <Bullets items={d.fueling.hydration} />
                </div>
                <div>
                  <h3 className="mb-1.5 text-sm font-semibold">After</h3>
                  <Bullets items={d.fueling.after} />
                </div>
                <p className="text-xs text-fg-subtle">{d.fueling.note}</p>
                <div className="border-t border-line pt-3">
                  <Field label="My fueling plan" htmlFor="fuel-notes" hint="Gels, timings, what worked on long runs.">
                    <Textarea id="fuel-notes" rows={3} maxLength={1000} value={fuelNotes ?? race.fueling?.notes ?? ""} onChange={(e) => setFuelNotes(e.target.value)} placeholder="e.g. Gel at 40 min, then every 35 min; water at every station" />
                  </Field>
                  {fuelNotes !== null && (
                    <Button
                      size="sm"
                      className="mt-2"
                      loading={busy === "fuel"}
                      onClick={async () => {
                        if (await patch({ fueling_notes: fuelNotes.trim() || null }, "fuel", "Fueling notes saved")) setFuelNotes(null);
                      }}
                    >
                      Save notes
                    </Button>
                  )}
                </div>
              </Card>
            </section>

            {/* Timeline */}
            <section>
              <SectionTitle icon={Clock}>Race-day timeline</SectionTitle>
              <Card className="p-5">
                <ol className="relative space-y-3 border-l-2 border-line pl-4">
                  {d.timeline.map((t, i) => (
                    <li key={i} className="relative">
                      <span className={cn("absolute -left-[23px] top-1 h-3 w-3 rounded-full border-2 border-card", t.offsetMin === 0 ? "bg-primary" : "bg-line")} aria-hidden />
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">{offsetText(t.offsetMin)}</p>
                      <p className="text-sm">{t.text}</p>
                    </li>
                  ))}
                </ol>
                <p className="mt-3 text-xs text-fg-subtle">Times are relative to your start time.</p>
              </Card>
            </section>

            {/* Checklist */}
            <section>
              <SectionTitle icon={CheckCircle2} right={<span className="text-xs text-fg-muted tabular">{doneCount}/{d.checklist.length}</span>}>
                Checklist
              </SectionTitle>
              <Card className="overflow-hidden">
                {d.checklist.length === 0 ? (
                  <RunEmpty icon={CheckCircle2} title="Checklist is empty" body="Restore the default items or add your own below." />
                ) : (
                  <div className="divide-y divide-line">
                    {categories.map((cat) => (
                      <div key={cat} className="py-2">
                        <p className="px-4 pb-1 pt-1 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">{cat}</p>
                        {d.checklist
                          .filter((c) => c.category === cat)
                          .map((c) => (
                            <div key={c.id} className="flex items-center gap-1 pr-2">
                              <button type="button" onClick={() => toggle(c)} className="flex min-w-0 flex-1 items-center gap-3 px-4 py-2 text-left" role="checkbox" aria-checked={c.done}>
                                {c.done ? <CheckCircle2 className="h-5 w-5 shrink-0 text-primary dark:text-primary-bright" aria-hidden /> : <Circle className="h-5 w-5 shrink-0 text-fg-subtle" aria-hidden />}
                                <span className={cn("text-sm", c.done && "text-fg-subtle line-through")}>{c.label}</span>
                              </button>
                              <button type="button" onClick={() => checklist({ action: "remove", id: c.id }, `rm-${c.id}`)} disabled={busy === `rm-${c.id}`} className="flex h-8 w-8 items-center justify-center rounded-full text-fg-subtle hover:bg-muted" aria-label={`Remove ${c.label}`}>
                                <X className="h-4 w-4" />
                              </button>
                            </div>
                          ))}
                      </div>
                    ))}
                  </div>
                )}
                <form
                  className="space-y-2 border-t border-line p-4"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const label = newItem.label.trim();
                    const category = newItem.category.trim() || "My items";
                    if (!label) return;
                    if (await checklist({ action: "add", race_id: id, category, label }, "add")) setNewItem({ category: newItem.category, label: "" });
                  }}
                >
                  <div className="flex gap-2">
                    <Input value={newItem.label} onChange={(e) => setNewItem({ ...newItem, label: e.target.value })} maxLength={160} placeholder="Add an item" aria-label="New checklist item" />
                    <Button type="submit" size="icon" className="h-12 w-12 shrink-0 rounded-2xl" loading={busy === "add"} aria-label="Add item">
                      {busy !== "add" && <Plus className="h-5 w-5" />}
                    </Button>
                  </div>
                  <Input list="checklist-cats" value={newItem.category} onChange={(e) => setNewItem({ ...newItem, category: e.target.value })} maxLength={40} placeholder="Category (optional)" aria-label="Category" className="h-10 text-sm" />
                  <datalist id="checklist-cats">
                    {categories.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <Button type="button" variant="outline" size="sm" loading={busy === "reset"} onClick={() => checklist({ action: "reset", race_id: id, defaults: false }, "reset")}>
                      <RotateCcw className="h-4 w-4" /> Uncheck all
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      loading={busy === "defaults"}
                      onClick={() => {
                        if (window.confirm("Replace your checklist with the default items? Custom items will be removed.")) checklist({ action: "reset", race_id: id, defaults: true }, "defaults");
                      }}
                    >
                      Restore defaults
                    </Button>
                  </div>
                </form>
              </Card>
            </section>

            {/* Taper */}
            <section>
              <SectionTitle icon={Flag}>Taper &amp; race week</SectionTitle>
              <Card className="overflow-hidden">
                {d.taper.length === 0 ? (
                  <p className="p-4 text-sm text-fg-muted">{race.plan_id ? "No sessions scheduled in the two weeks before this race." : "This race isn't part of your current training plan, so there are no taper sessions to show."}</p>
                ) : (
                  <div className="divide-y divide-line">
                    {d.taper.map((w) => (
                      <WorkoutRow key={w.id} w={w} units={units} href={`/run/workout/${w.id}`} showDate />
                    ))}
                  </div>
                )}
              </Card>
              <Card className="mt-3 space-y-2 p-5">
                <h3 className="flex items-center gap-1.5 text-sm font-semibold">
                  <Moon className="h-4 w-4 text-primary dark:text-primary-bright" aria-hidden /> Race-week guidance
                </h3>
                <Bullets
                  items={[
                    "Prioritise sleep across the whole week — the night before matters less than the nights leading up to it.",
                    "Nothing new: no new shoes, kit, foods, gels or supplements on race day.",
                    "No last-minute hard tests or long runs. The fitness is already built; taper runs keep you sharp.",
                    "Feeling sluggish or restless during the taper is normal.",
                    "Lay out your kit and check logistics the day before so race morning is calm.",
                    "If you're ill or injured, it's OK not to start. Another race will come.",
                  ]}
                />
              </Card>
            </section>

            {/* AI briefing */}
            <section>
              <SectionTitle icon={Sparkles}>Race briefing (AI)</SectionTitle>
              <Card className="p-5">
                {shownBriefing ? (
                  <>
                    <p className="whitespace-pre-line text-sm leading-relaxed">{shownBriefing}</p>
                    <div className="mt-3 flex items-center justify-between gap-2">
                      <p className="text-[11px] text-fg-subtle">AI-generated from your race details. Check anything important.</p>
                      <Button variant="ghost" size="sm" onClick={() => loadBriefing(true)} loading={busy === "briefing"}>
                        Refresh
                      </Button>
                    </div>
                  </>
                ) : (
                  <>
                    <p className="text-sm text-fg-muted">Get a short personalised briefing that pulls together your pacing, fueling and race-day plan.</p>
                    <Button variant="outline" className="mt-3" onClick={() => loadBriefing(false)} loading={busy === "briefing"}>
                      <Sparkles className="h-4 w-4" /> Create race briefing
                    </Button>
                  </>
                )}
              </Card>
            </section>
          </>
        )}

        {race.notes && (
          <section>
            <SectionTitle>Notes</SectionTitle>
            <Card className="p-4">
              <p className="whitespace-pre-line text-sm">{race.notes}</p>
            </Card>
          </section>
        )}

        <div className="flex gap-2">
          <Button variant="outline" className="flex-1" onClick={() => setEditing(true)}>
            <Pencil className="h-4 w-4" /> Edit details
          </Button>
          <Button variant="ghost" className="flex-1 text-danger" onClick={() => setDeleting(true)}>
            <Trash2 className="h-4 w-4" /> Delete race
          </Button>
        </div>
      </main>

      <Sheet open={editing} onOpenChange={setEditing} title="Edit race">
        {editing && <RaceForm units={units} initial={race} submitLabel="Save changes" onSubmit={saveEdit} busy={busy === "edit"} />}
      </Sheet>
      <Sheet open={deleting} onOpenChange={setDeleting} title="Delete this race?" description={race.plan_id ? "Its race-day session is removed from your plan. You can undo that plan change from your adjustments." : "This can't be undone."}>
        <div className="space-y-2">
          <Button variant="danger" className="w-full" onClick={remove} loading={busy === "delete"}>
            Delete {race.name}
          </Button>
          <Button variant="ghost" className="w-full" onClick={() => setDeleting(false)}>
            Cancel
          </Button>
        </div>
      </Sheet>
    </div>
  );
}

function ResultForm({ onSave, busy }: { onSave: (result: { status: "completed" | "dns" | "dnf"; time_s: number | null; feedback: { rating: number | null; notes: string | null } }) => Promise<boolean>; busy: boolean }) {
  const [status, setStatus] = useState<"completed" | "dns" | "dnf">("completed");
  const [time, setTime] = useState("");
  const [rating, setRating] = useState<number | null>(null);
  const [notes, setNotes] = useState("");
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    let time_s: number | null = null;
    if (status === "completed") {
      time_s = parseDuration(time);
      if (!time_s) return toast.error("Enter your finish time, e.g. 1:52:30.");
    }
    await onSave({ status, time_s, feedback: { rating, notes: notes.trim() || null } });
  };
  return (
    <section>
      <SectionTitle icon={Flag}>Log race result</SectionTitle>
      <Card className="p-5">
        <form onSubmit={submit} className="space-y-4">
          <Segmented<"completed" | "dns" | "dnf">
            value={status}
            onChange={setStatus}
            options={[
              { value: "completed", label: "Finished" },
              { value: "dnf", label: "DNF" },
              { value: "dns", label: "DNS" },
            ]}
          />
          {status === "completed" && (
            <Field label="Finish time" htmlFor="finish" hint="Chip time if you have it (h:mm:ss).">
              <Input id="finish" value={time} onChange={(e) => setTime(formatTimeDigits(e.target.value))} placeholder="h:mm:ss" inputMode="numeric" autoComplete="off" />
            </Field>
          )}
          {status !== "dns" && (
            <div>
              <p className="mb-1.5 text-[13px] font-medium text-fg-muted">How did it go?</p>
              <div className="flex gap-2" role="radiogroup" aria-label="Rating">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button key={n} type="button" role="radio" aria-checked={rating === n} onClick={() => setRating(rating === n ? null : n)} className={cn("h-11 flex-1 rounded-2xl border text-sm font-semibold transition", rating === n ? "border-primary bg-primary-soft text-primary dark:text-primary-bright" : "border-line bg-elevated text-fg-muted")}>
                    {n}
                  </button>
                ))}
              </div>
              <p className="mt-1 text-xs text-fg-subtle">1 = rough day · 5 = went brilliantly</p>
            </div>
          )}
          <Field label="Notes (optional)" htmlFor="result-notes">
            <Textarea id="result-notes" rows={3} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Weather, how pacing and fueling went, anything to remember" />
          </Field>
          <Button type="submit" className="w-full" loading={busy}>
            Save result
          </Button>
        </form>
      </Card>
    </section>
  );
}
