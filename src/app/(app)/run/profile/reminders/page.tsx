"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BellOff, BellRing, ChevronRight, Info } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { RunSubHeader } from "@/components/run/header";
import { ErrorCard, PageSkeleton } from "@/components/run/settings-fields";
import { Card, cn, Input, Section, Switch } from "@/components/ui/primitives";
import { api, errorMessage } from "@/lib/client/api";
import { useMe } from "@/lib/client/hooks";
import { NOTIFICATION_DEFAULTS, type NotificationKind } from "@/lib/notifications";

interface Pref {
  kind: NotificationKind;
  enabled: boolean;
  time_local: string;
  days: number[];
}

// 0 = Sunday, matching notification_preferences.days.
const DAY_SHORT = ["S", "M", "T", "W", "T", "F", "S"];
const DAY_NAME = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const WHEN: Partial<Record<NotificationKind, string>> = {
  run_workout: "Only on days with a scheduled workout.",
  run_long: "The evening before a scheduled long run.",
  run_strength: "Only on days with a strength session planned.",
  run_weekly: "When your weekly review is ready.",
  run_race: "In the days leading up to a race.",
  run_adjustment: "Only when a suggested change is waiting for you.",
  run_checkin: "After missed workouts or time away, to help you get going again.",
};

export default function RunRemindersPage() {
  const me = useMe();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["notif", "run"], queryFn: () => api<{ prefs: Pref[]; subscribed: boolean }>("/api/notifications?scope=run") });
  // Local edits override the fetched list (optimistic saves).
  const [edited, setPrefs] = useState<Pref[] | null>(null);
  const prefs = edited ?? q.data?.prefs ?? null;
  const seq = useRef(0);

  const save = async (next: Pref[]) => {
    const prev = prefs;
    setPrefs(next);
    const mine = ++seq.current;
    try {
      await api("/api/notifications", { method: "PUT", json: { prefs: next } });
      qc.invalidateQueries({ queryKey: ["notif"] });
    } catch (e) {
      if (mine === seq.current) setPrefs(prev);
      toast.error(errorMessage(e));
    }
  };
  const update = (idx: number, patch: Partial<Pref>) => prefs && void save(prefs.map((x, i) => (i === idx ? { ...x, ...patch } : x)));

  const pushConfigured = me.data?.integrations.push !== false;

  return (
    <div className="mx-auto max-w-xl pb-8">
      <RunSubHeader title="Reminders" subtitle="Fuel Run" back="/run/profile" />
      <div className="space-y-5 px-4 pt-2">
        {q.isPending ? (
          <PageSkeleton rows={5} />
        ) : q.isError ? (
          <ErrorCard message={errorMessage(q.error)} onRetry={() => q.refetch()} />
        ) : (
          <>
            <Link href="/profile/notifications" className="block">
              <Card className="flex items-center gap-3 p-4 transition hover:bg-muted/60">
                {q.data.subscribed ? <BellRing className="h-6 w-6 shrink-0 text-primary dark:text-primary-bright" /> : <BellOff className="h-6 w-6 shrink-0 text-fg-muted" />}
                <div className="min-w-0 flex-1">
                  <div className="font-semibold">{q.data.subscribed ? "Push notifications are on" : "Turn on push notifications"}</div>
                  <div className="text-xs text-fg-muted">
                    {!pushConfigured ? "Push isn't configured on this server yet." : q.data.subscribed ? "Manage devices or send a test in Fuel reminders." : "Reminders need push enabled on this device. Set it up in Fuel reminders."}
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 text-fg-subtle" />
              </Card>
            </Link>

            <Card className="flex gap-3 p-4 text-sm text-fg-muted">
              <Info className="h-5 w-5 shrink-0" aria-hidden />
              <p>Fuel Run only sends a reminder when it&apos;s relevant — for example, a workout reminder only goes out when a workout is actually scheduled that day. Reminders are friendly nudges, never guilt trips, and you can switch any of them off.</p>
            </Card>

            {prefs && (
              <Section title="Running reminders">
                <Card className="divide-y divide-line overflow-hidden">
                  {prefs.map((p, idx) => {
                    const label = NOTIFICATION_DEFAULTS[p.kind]?.label ?? p.kind;
                    return (
                      <div key={p.kind} className="space-y-2 px-4 py-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="font-medium">{label}</div>
                            {WHEN[p.kind] && <div className="text-xs text-fg-muted">{WHEN[p.kind]}</div>}
                          </div>
                          <Switch checked={p.enabled} label={label} onChange={(v) => update(idx, { enabled: v })} />
                        </div>
                        {p.enabled && (
                          <div className="flex flex-wrap items-center gap-2">
                            <Input type="time" className="h-9 w-36" value={p.time_local} aria-label={`${label} time`} onChange={(e) => e.target.value && update(idx, { time_local: e.target.value })} />
                            <div className="flex gap-1" role="group" aria-label={`${label} days`}>
                              {DAY_SHORT.map((d, di) => {
                                const on = p.days.includes(di);
                                return (
                                  <button
                                    key={di}
                                    type="button"
                                    onClick={() => {
                                      const days = on ? p.days.filter((x) => x !== di) : [...p.days, di].sort((x, y) => x - y);
                                      if (days.length) update(idx, { days });
                                      else toast.message("Keep at least one day, or switch the reminder off.");
                                    }}
                                    className={cn("h-8 w-8 rounded-full text-xs font-semibold", on ? "bg-primary text-on-primary" : "bg-muted text-fg-muted")}
                                    aria-pressed={on}
                                    aria-label={DAY_NAME[di]}
                                  >
                                    {d}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </Card>
                <p className="px-1 text-xs text-fg-subtle">
                  Times use your time zone{me.data?.profile.timezone ? ` (${me.data.profile.timezone})` : ""}.{" "}
                  <Link href="/profile/preferences" className="font-semibold text-primary dark:text-primary-bright">
                    Change it
                  </Link>
                  . Delivery can be a few minutes late.
                </p>
              </Section>
            )}
          </>
        )}
      </div>
    </div>
  );
}
