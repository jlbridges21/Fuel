"use client";
import { useQuery } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import {
  Archive,
  Bell,
  Bot,
  CalendarClock,
  CalendarPlus,
  ChevronRight,
  Copy,
  Download,
  FileText,
  Flag,
  History,
  LifeBuoy,
  Link2,
  MessageSquareX,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Settings2,
  SlidersHorizontal,
  Trash2,
  UserRound,
  UserX,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { RunHeader } from "@/components/run/header";
import { ConfirmSheet, ErrorCard, PageSkeleton, useRebuildPlan } from "@/components/run/settings-fields";
import { RunEmpty } from "@/components/run/ui";
import { Button, Card, cn, Field, Input, ListRow, Section, Select, Switch, Tag, Textarea } from "@/components/ui/primitives";
import { Sheet } from "@/components/ui/sheet";
import { api, errorMessage, haptic } from "@/lib/client/api";
import { useMe } from "@/lib/client/hooks";
import { useRefreshRun, useRunProfile, useUnits } from "@/lib/client/run";
import { GOAL_INFO } from "@/lib/run/catalog";
import { ZONE_LABEL, type Zone } from "@/lib/run/performance";
import { formatDistance, formatPaceRange } from "@/lib/run/units";

const chev = <ChevronRight className="h-4 w-4 text-fg-subtle" />;
const PACE_ZONES: Zone[] = ["recovery", "easy", "long", "steady", "marathon", "half", "threshold", "interval"];
const PAUSE_REASONS = [
  { value: "break", label: "Taking a break" },
  { value: "vacation", label: "Travel or vacation" },
  { value: "schedule", label: "Busy schedule" },
  { value: "fatigue", label: "Fatigue" },
  { value: "illness", label: "Illness" },
  { value: "pain", label: "Pain" },
  { value: "injury", label: "Injury" },
  { value: "other", label: "Something else" },
] as const;

interface PlanHistoryItem {
  id: string;
  title: string;
  goal_type: string;
  status: string;
  start_date: string;
  end_date: string;
  created_at: string;
}

const fmtDate = (d: string | null | undefined) => (d ? format(parseISO(d), "d MMM yyyy") : "—");
const goalLabel = (g: string) => (GOAL_INFO as Record<string, { label: string }>)[g]?.label ?? g;

const STATUS_TONE: Record<string, "success" | "warning" | "neutral" | "primary"> = { active: "success", paused: "warning", archived: "neutral", completed: "primary" };

/** A row that's a plain anchor (downloads and API links shouldn't go through the router). */
function AnchorRow({ href, icon, title, subtitle, download }: { href: string; icon: ReactNode; title: string; subtitle?: string; download?: boolean }) {
  return (
    <a href={href} download={download || undefined} className="flex w-full items-center gap-3 px-4 py-3 transition hover:bg-muted/60 active:bg-muted">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary dark:text-primary-bright">{icon}</span>
      <span className="min-w-0 flex-1 text-left">
        <span className="block truncate text-[15px] font-medium">{title}</span>
        {subtitle && <span className="block truncate text-xs text-fg-muted">{subtitle}</span>}
      </span>
      <Download className="h-4 w-4 text-fg-subtle" aria-hidden />
    </a>
  );
}

export default function RunProfilePage() {
  const me = useMe();
  const q = useRunProfile();
  const units = useUnits();
  const refresh = useRefreshRun();
  const router = useRouter();
  const history = useQuery({ queryKey: ["run", "plan", "history"], queryFn: () => api<{ history: PlanHistoryItem[] }>("/api/run/plan").then((r) => r.history ?? []), staleTime: 60_000 });
  const { rebuild, busy: rebuilding } = useRebuildPlan();

  const [sheet, setSheet] = useState<null | "pause" | "rebuild" | "archive" | "delete" | "reset" | "coach" | "calendar">(null);
  const [pauseReason, setPauseReason] = useState<(typeof PAUSE_REASONS)[number]["value"]>("break");
  const [pauseUntil, setPauseUntil] = useState("");
  const [pauseNotes, setPauseNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [calLink, setCalLink] = useState<null | { url: string; webcal: string }>(null);
  const [calRevoked, setCalRevoked] = useState(false);
  const [aiSaving, setAiSaving] = useState(false);

  const close = () => setSheet(null);

  const planAction = async (json: Record<string, unknown>, success: string) => {
    try {
      await api("/api/run/plan", { method: "POST", json });
      haptic("success");
      refresh();
      toast.success(success);
      return true;
    } catch (e) {
      toast.error(errorMessage(e));
      return false;
    }
  };

  if (q.isPending) {
    return (
      <div className="mx-auto max-w-xl pb-8">
        <RunHeader subtitle="Profile" />
        <div className="px-4 pt-2">
          <PageSkeleton rows={6} />
        </div>
      </div>
    );
  }
  if (q.isError) {
    return (
      <div className="mx-auto max-w-xl pb-8">
        <RunHeader subtitle="Profile" />
        <div className="px-4 pt-2">
          <ErrorCard message={errorMessage(q.error)} onRetry={() => q.refetch()} />
        </div>
      </div>
    );
  }

  const { runner, ability, intensity, recentFromFuel: recent, plan } = q.data;
  const name = me.data?.profile.display_name ?? me.data?.profile.email ?? "Runner";
  const paused = plan?.status === "paused";
  const hasCalendarSub = !calRevoked && (Boolean(calLink) || Boolean((runner as unknown as { calendar_token_hash?: string | null } | null)?.calendar_token_hash));
  const paces = PACE_ZONES.filter((z) => intensity.paces[z]);
  const previousPlans = (history.data ?? []).filter((p) => p.id !== plan?.id);

  const toggleAi = async (v: boolean) => {
    setAiSaving(true);
    try {
      await api("/api/run/profile", { method: "PUT", json: { ai_coaching: v } });
      refresh();
      toast.success(v ? "AI coaching turned on" : "AI coaching turned off");
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setAiSaving(false);
  };

  const createCalendar = async () => {
    setBusy(true);
    try {
      const r = await api<{ url: string; webcal: string }>("/api/run/calendar", { method: "POST" });
      setCalLink(r);
      setCalRevoked(false);
      refresh();
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setBusy(false);
  };

  const revokeCalendar = async () => {
    setBusy(true);
    try {
      await api("/api/run/calendar", { method: "DELETE" });
      setCalLink(null);
      setCalRevoked(true);
      refresh();
      toast.success("Subscription link revoked");
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setBusy(false);
  };

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Link copied");
    } catch {
      toast.error("Couldn't copy. Select the link and copy it manually.");
    }
  };

  return (
    <div className="mx-auto max-w-xl pb-8">
      <RunHeader subtitle="Profile" />
      <div className="space-y-5 px-4 pt-2">
        {!runner ? (
          <Card>
            <RunEmpty
              icon={UserRound}
              title="No running profile yet"
              body="Set up Fuel Run to get a training plan built around your schedule and current fitness."
              action={
                <Link href="/run/onboarding">
                  <Button>Get started</Button>
                </Link>
              }
            />
          </Card>
        ) : (
          <>
            {/* Identity, category and current plan */}
            <Card className="space-y-4 p-4">
              <div className="flex items-center gap-4">
                <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-primary text-xl font-bold text-on-primary">{name.charAt(0).toUpperCase()}</span>
                <div className="min-w-0">
                  <div className="truncate text-lg font-bold">{name}</div>
                  {ability ? <div className="text-sm font-medium text-primary dark:text-primary-bright">{ability.label}</div> : <div className="text-sm text-fg-muted">Runner category not set</div>}
                </div>
              </div>
              {ability && (
                <div className="rounded-2xl bg-muted p-3 text-sm">
                  <p>{ability.text}</p>
                  <p className="mt-1 text-xs text-fg-muted">This is a training category that shapes your plan, not a judgement.</p>
                  <Link href="/run/profile/settings#category" className="mt-2 inline-block text-sm font-semibold text-primary dark:text-primary-bright">
                    Correct this
                  </Link>
                </div>
              )}
              <div className="border-t border-line pt-3">
                <div className="text-xs font-semibold uppercase tracking-wide text-fg-muted">Current plan</div>
                {plan ? (
                  <div className="mt-1">
                    <div className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate font-semibold">{plan.title}</span>
                      <Tag tone={STATUS_TONE[plan.status] ?? "neutral"}>{plan.status === "active" ? "Active" : plan.status === "paused" ? "Paused" : plan.status}</Tag>
                    </div>
                    <div className="text-sm text-fg-muted">
                      {goalLabel(plan.goal_type)} · {fmtDate(plan.start_date)} – {fmtDate(plan.end_date)}
                    </div>
                  </div>
                ) : (
                  <div className="mt-1 text-sm text-fg-muted">
                    No active plan.{" "}
                    <Link href="/run/onboarding?new=1" className="font-semibold text-primary dark:text-primary-bright">
                      Create one
                    </Link>
                  </div>
                )}
              </div>
            </Card>

            {/* Recent running */}
            <Section title="Recent running">
              <Card className="p-4">
                {recent && recent.runs > 0 ? (
                  <>
                    <div className="grid grid-cols-3 gap-3 text-center">
                      <div>
                        <div className="text-lg font-bold">{formatDistance(recent.weeklyKm, units)}</div>
                        <div className="text-xs text-fg-muted">per week</div>
                      </div>
                      <div>
                        <div className="text-lg font-bold">{Math.round(recent.runsPerWeek * 10) / 10}</div>
                        <div className="text-xs text-fg-muted">runs / week</div>
                      </div>
                      <div>
                        <div className="text-lg font-bold">{formatDistance(recent.longestKm, units)}</div>
                        <div className="text-xs text-fg-muted">longest</div>
                      </div>
                    </div>
                    <p className="mt-3 text-xs text-fg-subtle">From runs recorded in Fuel{recent.sources.length ? ` (${recent.sources.join(", ")})` : ""}.</p>
                  </>
                ) : (
                  <p className="text-sm text-fg-muted">No recent runs recorded in Fuel yet. Logged and synced runs will show here.</p>
                )}
              </Card>
            </Section>

            {/* Paces */}
            <Section title="Pace ranges">
              <Card className="overflow-hidden">
                {paces.length ? (
                  <ul className="divide-y divide-line">
                    {paces.map((z) => (
                      <li key={z} className="flex items-center justify-between px-4 py-2.5 text-sm">
                        <span className="text-fg-muted">{ZONE_LABEL[z]}</span>
                        <span className="font-semibold tabular-nums">{formatPaceRange(intensity.paces[z], units)}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="p-4 text-sm text-fg-muted">Pace ranges appear once Fuel Run has enough information about your running.</p>
                )}
                {intensity.effortLed && <p className="border-t border-line px-4 py-3 text-xs text-fg-muted">These are effort-led estimates. Run by feel first; they&apos;ll sharpen as you log runs or add a recent race result.</p>}
              </Card>
            </Section>

            {/* Heart rate */}
            <Section title="Heart-rate zones">
              <Card className="overflow-hidden">
                {intensity.hr ? (
                  <>
                    <div className="flex items-center gap-2 px-4 pt-3 text-sm">
                      <span className="min-w-0 flex-1 truncate text-fg-muted">{intensity.hr.label}</span>
                      {intensity.hr.estimated && <Tag tone="warning">Estimated</Tag>}
                    </div>
                    <ul className="divide-y divide-line">
                      {intensity.hr.zones.map((z) => (
                        <li key={z.zone} className="flex items-center justify-between px-4 py-2.5 text-sm">
                          <span className="text-fg-muted">Zone {z.zone}</span>
                          <span className="font-semibold tabular-nums">
                            {z.low}–{z.high} bpm
                          </span>
                        </li>
                      ))}
                    </ul>
                    {intensity.hr.estimated && <p className="border-t border-line px-4 py-3 text-xs text-fg-muted">Based on an estimated maximum. Add a measured max or threshold heart rate in training settings if you know it.</p>}
                  </>
                ) : (
                  <p className="p-4 text-sm text-fg-muted">
                    Add your age or heart-rate details in{" "}
                    <Link href="/run/profile/settings#heart-rate" className="font-semibold text-primary dark:text-primary-bright">
                      training settings
                    </Link>{" "}
                    to see heart-rate zones.
                  </p>
                )}
              </Card>
            </Section>

            <Section title="Training">
              <Card className="divide-y divide-line overflow-hidden">
                <ListRow href="/run/profile/settings" icon={<SlidersHorizontal className="h-5 w-5" />} title="Training settings" subtitle="Schedule, preferences, heart rate, strength" right={chev} />
                <ListRow href="/run/profile/reminders" icon={<Bell className="h-5 w-5" />} title="Reminders" subtitle="Workout, long-run and race reminders" right={chev} />
                <ListRow href="/run/races" icon={<Flag className="h-5 w-5" />} title="Races" right={chev} />
                <ListRow href="/run/adjust" icon={<LifeBuoy className="h-5 w-5" />} title="Something changed" subtitle="Injury, illness, travel, missed workouts" right={chev} />
                <ListRow href="/run/history" icon={<History className="h-5 w-5" />} title="Adjustment history" subtitle="Every plan change, with undo" right={chev} />
              </Card>
            </Section>

            {plan && (
              <Section title="Exports">
                <Card className="divide-y divide-line overflow-hidden">
                  <AnchorRow href="/api/run/export?format=csv" download icon={<FileText className="h-5 w-5" />} title="Download CSV" subtitle="Planned workouts with your results" />
                  <AnchorRow href="/api/run/export?format=ics" download icon={<CalendarPlus className="h-5 w-5" />} title="Download calendar (.ics)" subtitle="A one-time snapshot of your plan" />
                  <ListRow href="/run/plan/print" icon={<FileText className="h-5 w-5" />} title="Printable plan / PDF" right={chev} />
                  <ListRow onClick={() => setSheet("calendar")} icon={<Link2 className="h-5 w-5" />} title="Calendar subscription" subtitle={hasCalendarSub ? "Link active · updates automatically" : "Keep your calendar in sync"} right={chev} />
                </Card>
              </Section>
            )}

            <Section title="Plan management">
              <Card className="divide-y divide-line overflow-hidden">
                {plan &&
                  (paused ? (
                    <ListRow icon={<Play className="h-5 w-5" />} title="Resume plan" subtitle="Your first days back are eased if you were away a while" onClick={() => void planAction({ action: "resume" }, "Welcome back — your plan is active again")} />
                  ) : (
                    <ListRow icon={<Pause className="h-5 w-5" />} title="Pause plan" subtitle="Keep sessions but suspend them until you resume" onClick={() => setSheet("pause")} />
                  ))}
                {plan && <ListRow icon={<RefreshCw className="h-5 w-5" />} title="Rebuild plan from current settings" subtitle="Rebuilds upcoming weeks; history is kept" onClick={() => setSheet("rebuild")} />}
                <ListRow href="/run/onboarding?new=1" icon={<Plus className="h-5 w-5" />} title="Create new plan" subtitle="New goal or race" right={chev} />
                {plan && <ListRow icon={<Archive className="h-5 w-5" />} title="Archive plan" subtitle="Stop this plan and keep it in your history" onClick={() => setSheet("archive")} />}
              </Card>
              <div className="pt-1">
                <h3 className="px-1 pb-1 text-xs font-semibold text-fg-muted">Previous plans</h3>
                {history.isPending ? (
                  <Card className="p-4 text-sm text-fg-muted">Loading…</Card>
                ) : history.isError ? (
                  <ErrorCard message={errorMessage(history.error)} onRetry={() => history.refetch()} />
                ) : previousPlans.length ? (
                  <Card className="divide-y divide-line overflow-hidden">
                    {previousPlans.map((p) => (
                      <div key={p.id} className="flex items-center gap-3 px-4 py-3">
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[15px] font-medium">{p.title}</div>
                          <div className="truncate text-xs text-fg-muted">
                            {goalLabel(p.goal_type)} · {fmtDate(p.start_date)} – {fmtDate(p.end_date)}
                          </div>
                        </div>
                        <Tag tone={STATUS_TONE[p.status] ?? "neutral"}>{p.status}</Tag>
                      </div>
                    ))}
                  </Card>
                ) : (
                  <Card className="p-4 text-sm text-fg-muted">No previous plans.</Card>
                )}
              </div>
            </Section>

            <Section title="Privacy">
              <Card className="divide-y divide-line overflow-hidden">
                <div className="flex items-center gap-3 px-4 py-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary dark:text-primary-bright">
                    <Bot className="h-5 w-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[15px] font-medium">AI coaching</div>
                    <div className="text-xs text-fg-muted">Coach chat, plan explanations and free-text help. Your plan itself is always built by rules, not AI.</div>
                  </div>
                  <Switch checked={runner.ai_coaching} disabled={aiSaving} onChange={toggleAi} label="AI coaching" />
                </div>
                <ListRow icon={<MessageSquareX className="h-5 w-5" />} title="Clear coach conversations" subtitle="Deletes your Fuel Run coach chat history" onClick={() => setSheet("coach")} />
                {plan && <ListRow danger icon={<Trash2 className="h-5 w-5" />} title="Delete plan" subtitle="Permanently removes this plan and its workouts" onClick={() => setSheet("delete")} />}
                <ListRow danger icon={<UserX className="h-5 w-5" />} title="Remove running profile" subtitle="Clears your Fuel Run setup answers and settings" onClick={() => setSheet("reset")} />
                <ListRow href="/profile/account" icon={<UserRound className="h-5 w-5" />} title="Delete Fuel account" subtitle="Managed in your Fuel account settings" right={chev} />
              </Card>
            </Section>
          </>
        )}

        <Section title="Shared Fuel settings">
          <Card className="overflow-hidden">
            <ListRow href="/profile/preferences" icon={<Settings2 className="h-5 w-5" />} title="Units, theme & time zone" subtitle="Shared with Fuel nutrition" right={chev} />
          </Card>
        </Section>
      </div>

      {/* Pause */}
      <Sheet open={sheet === "pause"} onOpenChange={(v) => !v && close()} title="Pause your plan" description="Upcoming sessions are kept but suspended until you resume.">
        <div className="space-y-4">
          <Field label="Reason" htmlFor="pause-reason">
            <Select id="pause-reason" value={pauseReason} onChange={(e) => setPauseReason(e.target.value as typeof pauseReason)}>
              {PAUSE_REASONS.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Until (optional)" htmlFor="pause-until" hint="Leave empty to pause until you resume yourself.">
            <Input id="pause-until" type="date" min={q.data.today} value={pauseUntil} onChange={(e) => setPauseUntil(e.target.value)} />
          </Field>
          <Field label="Notes (optional)" htmlFor="pause-notes">
            <Textarea id="pause-notes" rows={2} maxLength={500} value={pauseNotes} onChange={(e) => setPauseNotes(e.target.value)} />
          </Field>
          {(pauseReason === "injury" || pauseReason === "pain" || pauseReason === "illness") && (
            <p className="text-xs text-fg-muted">
              For injury, pain or illness, the{" "}
              <Link href="/run/adjust" className="font-semibold text-primary dark:text-primary-bright">
                Something changed
              </Link>{" "}
              workflows give more tailored adjustments.
            </p>
          )}
          <Button
            className="w-full"
            loading={busy}
            onClick={async () => {
              setBusy(true);
              const ok = await planAction({ action: "pause", reason: pauseReason, until: pauseUntil || null, notes: pauseNotes.trim() || null }, "Plan paused. Rest well.");
              setBusy(false);
              if (ok) {
                setPauseUntil("");
                setPauseNotes("");
                close();
              }
            }}
          >
            Pause plan
          </Button>
        </div>
      </Sheet>

      <ConfirmSheet
        open={sheet === "rebuild"}
        onOpenChange={(v) => !v && close()}
        title="Rebuild your plan?"
        confirmLabel={rebuilding ? "Rebuilding…" : "Rebuild plan"}
        onConfirm={async () => {
          if (await rebuild("Plan rebuilt from your updated settings")) close();
        }}
      >
        <p className="text-sm text-fg-muted">Fuel Run will rebuild upcoming weeks from your current settings and recent running. Completed workouts and your history are kept in the previous plan, and you can undo the rebuild for a short while afterwards.</p>
      </ConfirmSheet>

      <ConfirmSheet
        open={sheet === "archive"}
        onOpenChange={(v) => !v && close()}
        title="Archive this plan?"
        confirmLabel="Archive plan"
        onConfirm={async () => {
          if (await planAction({ action: "archive" }, "Plan archived")) close();
        }}
      >
        <p className="text-sm text-fg-muted">Upcoming workouts are removed and the plan moves to your previous plans. Your completed runs and results stay.</p>
      </ConfirmSheet>

      <ConfirmSheet
        open={sheet === "delete"}
        onOpenChange={(v) => !v && close()}
        title="Delete this plan?"
        danger
        typeToConfirm="DELETE"
        confirmLabel="Delete plan"
        onConfirm={async () => {
          if (await planAction({ action: "delete", confirm: "DELETE" }, "Plan deleted")) close();
        }}
      >
        <p className="text-sm text-fg-muted">This permanently deletes the plan, its scheduled workouts and its adjustment history. This can&apos;t be undone. Archiving keeps it instead.</p>
      </ConfirmSheet>

      <ConfirmSheet
        open={sheet === "reset"}
        onOpenChange={(v) => !v && close()}
        title="Remove your running profile?"
        danger
        confirmLabel="Remove profile"
        onConfirm={async () => {
          try {
            await api("/api/run/profile", { method: "PUT", json: { reset: true } });
            refresh();
            toast.success("Running profile removed");
            close();
            router.push("/run");
          } catch (e) {
            toast.error(errorMessage(e));
          }
        }}
      >
        <p className="text-sm text-fg-muted">Your setup answers, runner category, paces and training settings are deleted. Your races, results and any plan stay unless you delete the plan first. You can set Fuel Run up again at any time.</p>
      </ConfirmSheet>

      <ConfirmSheet
        open={sheet === "coach"}
        onOpenChange={(v) => !v && close()}
        title="Clear coach conversations?"
        danger
        confirmLabel="Clear conversations"
        onConfirm={async () => {
          try {
            await api("/api/run/coach", { method: "DELETE" });
            refresh();
            toast.success("Coach conversations cleared");
            close();
          } catch (e) {
            toast.error(errorMessage(e));
          }
        }}
      >
        <p className="text-sm text-fg-muted">All Fuel Run coach chats are permanently deleted. Your plan and Fuel nutrition coach chats aren&apos;t affected.</p>
      </ConfirmSheet>

      {/* Calendar subscription */}
      <Sheet open={sheet === "calendar"} onOpenChange={(v) => !v && close()} title="Calendar subscription" description="A private link your calendar app checks for updates.">
        <div className="space-y-4 text-sm">
          <div className="rounded-2xl bg-muted p-3 text-fg-muted">
            <p>
              <span className="font-semibold text-fg">Subscription link:</span> stays in sync — when your plan changes, your calendar updates on its own (calendar apps usually refresh every few hours).
            </p>
            <p className="mt-2">
              <span className="font-semibold text-fg">Downloaded .ics file:</span> a one-time snapshot that does <span className="font-semibold">not</span> update when your plan changes.
            </p>
          </div>
          <p className="text-xs text-fg-subtle">Anyone with the link can see workout titles, dates and targets — nothing else. Revoke it at any time.</p>
          {calLink ? (
            <div className="space-y-3">
              <div className="break-all rounded-2xl border border-line bg-elevated p-3 font-mono text-xs">{calLink.url}</div>
              <div className="flex gap-2">
                <Button variant="secondary" className="flex-1" onClick={() => void copy(calLink.url)}>
                  <Copy className="h-4 w-4" /> Copy link
                </Button>
                <a href={calLink.webcal} className="flex-1">
                  <Button className="w-full">
                    <CalendarClock className="h-4 w-4" /> Open in calendar
                  </Button>
                </a>
              </div>
            </div>
          ) : hasCalendarSub ? (
            <p className="text-fg-muted">A subscription link is active. For privacy the link can only be shown once; create a new one to replace it (the old link stops working).</p>
          ) : null}
          <div className="flex gap-2">
            <Button variant={calLink ? "outline" : "primary"} className="flex-1" loading={busy} onClick={createCalendar}>
              <Link2 className="h-4 w-4" /> {hasCalendarSub ? "Create new link" : "Create link"}
            </Button>
            {hasCalendarSub && (
              <Button variant="outline" className={cn("flex-1 text-danger")} disabled={busy} onClick={revokeCalendar}>
                Revoke
              </Button>
            )}
          </div>
        </div>
      </Sheet>
    </div>
  );
}
