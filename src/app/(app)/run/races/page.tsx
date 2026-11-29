"use client";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, ChevronRight, Plus, Trophy } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { RunSubHeader } from "@/components/run/header";
import { PriorityBadge, RaceForm, type RacePayload, type RaceRow } from "@/components/run/race-form";
import { RunEmpty } from "@/components/run/ui";
import { Button, Card, cn, Skeleton, Tag } from "@/components/ui/primitives";
import { Sheet } from "@/components/ui/sheet";
import { api, errorMessage } from "@/lib/client/api";
import { useRefreshRun, useUnits } from "@/lib/client/run";
import type { PredictionResult } from "@/lib/run/performance";
import { formatDuration } from "@/lib/run/units";

type ListRace = RaceRow & { prediction: PredictionResult | null };
interface RacesResponse {
  today: string;
  planRaceId: string | null;
  fitness: { index: number | null; confidence: string; weeklyKm: number; longestKm: number };
  races: ListRace[];
}
interface CreateResponse {
  race: RaceRow;
  integrated?: boolean;
  effort?: string;
  recoveryDays?: number;
  reason?: string;
  needsPlan?: boolean;
}

const fmtDate = (iso: string) => new Date(iso + "T12:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to + "T12:00:00") - Date.parse(from + "T12:00:00")) / 86_400_000);
const num = (v: number | string | null | undefined) => (v === null || v === undefined || v === "" ? null : Number(v));


function countdown(days: number) {
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  if (days < 0) return `${-days} days ago`;
  return `In ${days} days`;
}

function EstimateLine({ prediction }: { prediction: PredictionResult | null }) {
  if (!prediction) return <span className="text-xs text-fg-subtle">Estimate appears once Fuel Run knows your fitness.</span>;
  if ("unsupported" in prediction) return <span className="text-xs text-fg-subtle">No estimate: {prediction.reason}</span>;
  return (
    <span className="text-xs text-fg-muted tabular">
      Estimate {formatDuration(prediction.low)}–{formatDuration(prediction.high)} · {prediction.confidence} confidence
    </span>
  );
}

const STATUS_LABEL: Record<string, string> = { completed: "Finished", dns: "Did not start", dnf: "Did not finish", cancelled: "Cancelled", upcoming: "Result not logged" };

export default function RacesPage() {
  const units = useUnits();
  const refresh = useRefreshRun();
  const q = useQuery({ queryKey: ["run", "races"], queryFn: () => api<RacesResponse>("/api/run/races"), staleTime: 20_000 });
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [needsPlan, setNeedsPlan] = useState<string | null>(null);

  const create = async (payload: RacePayload) => {
    setBusy(true);
    try {
      const r = await api<CreateResponse>("/api/run/races", { method: "POST", json: payload });
      setAdding(false);
      refresh();
      if (r.needsPlan) {
        setNeedsPlan(r.race.name);
        toast.success("Race added");
      } else if (r.integrated) {
        toast.success(`Added to your plan — sessions around it were eased${r.recoveryDays ? `; ~${r.recoveryDays} easier days after` : ""}.`);
      } else if (r.race.status !== "upcoming") {
        toast.success("Past race saved as a result.");
      } else if (r.reason === "outside_plan") {
        toast.success("Race added. It falls outside your current plan's dates, so the plan wasn't changed.");
      } else {
        toast.success("Race added");
      }
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const data = q.data;
  const upcoming = (data?.races ?? []).filter((r) => r.status === "upcoming" && r.race_date >= data!.today);
  const past = (data?.races ?? []).filter((r) => !(r.status === "upcoming" && r.race_date >= data!.today)).reverse();

  return (
    <div className="pb-32">
      <RunSubHeader
        title="Races"
        back="/run"
        right={
          <Button size="sm" onClick={() => setAdding(true)} aria-label="Add race">
            <Plus className="h-4 w-4" /> Add race
          </Button>
        }
      />
      <main className="mx-auto max-w-xl space-y-5 px-4 pt-2">
        {q.isLoading ? (
          <div className="space-y-3">
            <Skeleton className="h-28" />
            <Skeleton className="h-28" />
            <Skeleton className="h-20" />
          </div>
        ) : q.isError ? (
          <Card className="p-5 text-center">
            <p className="text-sm text-fg-muted">{errorMessage(q.error)}</p>
            <Button variant="outline" size="sm" className="mt-3" onClick={() => q.refetch()}>
              Try again
            </Button>
          </Card>
        ) : (
          <>
            {needsPlan && (
              <Card className="border-primary/40 bg-primary-soft p-4">
                <p className="text-sm font-semibold">{needsPlan} is saved</p>
                <p className="mt-0.5 text-sm text-fg-muted">You don&apos;t have a training plan yet. Fuel Run can build one around this race.</p>
                <div className="mt-3 flex gap-2">
                  <Link href="/run/onboarding?new=1" className="inline-flex h-9 items-center rounded-xl bg-primary px-3 text-sm font-semibold text-on-primary">
                    Build a plan for this race
                  </Link>
                  <Button variant="ghost" size="sm" onClick={() => setNeedsPlan(null)}>
                    Later
                  </Button>
                </div>
              </Card>
            )}

            <section>
              <h2 className="mb-2 px-1 text-[13px] font-semibold uppercase tracking-wide text-fg-subtle">Upcoming</h2>
              {upcoming.length === 0 ? (
                <Card>
                  <RunEmpty icon={Trophy} title="No upcoming races" body="Add a race to get a countdown, pacing plan, fueling guide and checklist." action={<Button onClick={() => setAdding(true)}>Add race</Button>} />
                </Card>
              ) : (
                <div className="space-y-3">
                  {upcoming.map((r) => {
                    const d = daysBetween(data!.today, r.race_date);
                    const target = num(r.target_time_s);
                    return (
                      <Link key={r.id} href={`/run/races/${r.id}`} className="block">
                        <Card className="p-4 transition active:bg-muted">
                          <div className="flex items-start gap-3">
                            <PriorityBadge p={r.priority} className="mt-0.5" />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <h3 className="truncate text-[15px] font-semibold">{r.name}</h3>
                                {data!.planRaceId === r.id && <Tag tone="primary">Plan goal</Tag>}
                              </div>
                              <p className="text-xs text-fg-muted">
                                {r.label} · {fmtDate(r.race_date)}
                              </p>
                              <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                                <span className="text-sm font-semibold text-primary dark:text-primary-bright">{countdown(d)}</span>
                                {target && <span className="text-xs text-fg-muted tabular">Target {formatDuration(target)}</span>}
                              </div>
                              <div className="mt-1">
                                <EstimateLine prediction={r.prediction} />
                              </div>
                            </div>
                            <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-fg-subtle" aria-hidden />
                          </div>
                        </Card>
                      </Link>
                    );
                  })}
                </div>
              )}
            </section>

            {past.length > 0 && (
              <section>
                <h2 className="mb-2 px-1 text-[13px] font-semibold uppercase tracking-wide text-fg-subtle">Past races</h2>
                <Card className="divide-y divide-line overflow-hidden">
                  {past.map((r) => {
                    const result = num(r.result_time_s);
                    const target = num(r.target_time_s);
                    const diff = result && target ? result - target : null;
                    return (
                      <Link key={r.id} href={`/run/races/${r.id}`} className="flex items-center gap-3 px-4 py-3 transition active:bg-muted">
                        <PriorityBadge p={r.priority} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[15px] font-semibold">{r.name}</span>
                          <span className="flex items-center gap-1 text-xs text-fg-muted">
                            <CalendarDays className="h-3 w-3" aria-hidden /> {r.label} · {fmtDate(r.race_date)}
                          </span>
                        </span>
                        <span className="text-right">
                          {result ? (
                            <>
                              <span className="block text-sm font-semibold tabular">{formatDuration(result)}</span>
                              {diff !== null && <span className={cn("block text-[11px] tabular", diff <= 0 ? "text-success" : "text-fg-muted")}>{diff <= 0 ? `${formatDuration(-diff)} under target` : `${formatDuration(diff)} over target`}</span>}
                            </>
                          ) : (
                            <span className="text-xs text-fg-muted">{STATUS_LABEL[r.status] ?? r.status}</span>
                          )}
                        </span>
                        <ChevronRight className="h-4 w-4 shrink-0 text-fg-subtle" aria-hidden />
                      </Link>
                    );
                  })}
                </Card>
              </section>
            )}

            <p className="px-1 text-xs text-fg-subtle">Estimates are ranges based on your recent training and results — they&apos;re a guide, not a promise.</p>
          </>
        )}
      </main>

      <Sheet open={adding} onOpenChange={setAdding} title="Add race" description={units === "imperial" ? "Distances and elevation in miles and feet." : "Distances and elevation in kilometres and metres."}>
        {adding && <RaceForm units={units} submitLabel="Add race" onSubmit={create} busy={busy} />}
      </Sheet>
    </div>
  );
}
