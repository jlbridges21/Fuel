"use client";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useOpsQuery } from "@/components/ops/context";
import { ErrorNote, OpsPageHeader, Panel } from "@/components/ops/ui";
import { Button, Field, Select, Skeleton, Switch } from "@/components/ui/primitives";
import { api, errorMessage } from "@/lib/client/api";
import { ALERT_KEYS, ALERT_LABEL, type NotificationSettings } from "@/lib/ops/notify-config";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function hourLabel(h: number) {
  const d = new Date(2026, 0, 1, h);
  return d.toLocaleTimeString("en-US", { hour: "numeric" });
}

export default function MyNotificationsPage() {
  const qc = useQueryClient();
  const q = useOpsQuery<{ settings: NotificationSettings; timezone: string }>(["me-notifications"], "/api/ops/me/notifications");
  const [draft, setDraft] = useState<NotificationSettings | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- seed the form once data arrives
    if (q.data && !draft) setDraft(q.data.settings);
  }, [q.data, draft]);

  const save = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      const { digest_frequency, digest_channel, send_hour, weekly_day, alerts } = draft;
      await api("/api/ops/me/notifications", { method: "PUT", json: { digest_frequency, digest_channel, send_hour, weekly_day, alerts } });
      toast.success("Notification settings saved");
      qc.invalidateQueries({ queryKey: ["ops", "me-notifications"] });
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <OpsPageHeader
        title="My notifications"
        description={`Your own digest and alerts. Times use your profile time zone${q.data ? ` (${q.data.timezone})` : ""}.`}
        actions={
          <Button size="sm" onClick={save} loading={saving} disabled={!draft}>
            Save
          </Button>
        }
      />
      {q.error && <ErrorNote error={q.error} onRetry={() => q.refetch()} />}
      {!draft ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <Panel title="Business digest" description="A summary of sign-ups, trials, conversions, revenue, AI spend and email performance, with links into the dashboard.">
            <div className="space-y-4">
              <Field label="How often" htmlFor="freq">
                <Select id="freq" value={draft.digest_frequency} onChange={(e) => setDraft({ ...draft, digest_frequency: e.target.value as NotificationSettings["digest_frequency"] })}>
                  <option value="off">Off</option>
                  <option value="daily">Daily</option>
                  <option value="weekly">Weekly</option>
                  <option value="monthly">Monthly (1st of the month)</option>
                </Select>
              </Field>
              {draft.digest_frequency !== "off" && (
                <>
                  <Field label="Send by" htmlFor="channel">
                    <Select id="channel" value={draft.digest_channel} onChange={(e) => setDraft({ ...draft, digest_channel: e.target.value as NotificationSettings["digest_channel"] })}>
                      <option value="email">Email</option>
                      <option value="push">Push notification</option>
                      <option value="both">Email and push</option>
                    </Select>
                  </Field>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="At" htmlFor="hour">
                      <Select id="hour" value={draft.send_hour} onChange={(e) => setDraft({ ...draft, send_hour: Number(e.target.value) })}>
                        {Array.from({ length: 24 }, (_, h) => (
                          <option key={h} value={h}>
                            {hourLabel(h)}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    {draft.digest_frequency === "weekly" && (
                      <Field label="On" htmlFor="day">
                        <Select id="day" value={draft.weekly_day} onChange={(e) => setDraft({ ...draft, weekly_day: Number(e.target.value) })}>
                          {DAYS.map((d, i) => (
                            <option key={d} value={i}>
                              {d}
                            </option>
                          ))}
                        </Select>
                      </Field>
                    )}
                  </div>
                </>
              )}
            </div>
          </Panel>
          <Panel title="Alerts" description="Sent as they happen (at most once a day each), by the same channel as your digest.">
            <ul className="space-y-4">
              {ALERT_KEYS.map((k) => (
                <li key={k} className="flex items-start justify-between gap-4">
                  <div>
                    <div className="text-sm font-medium" id={`alert-${k}`}>
                      {ALERT_LABEL[k].label}
                    </div>
                    <div className="text-xs text-fg-muted">{ALERT_LABEL[k].hint}</div>
                  </div>
                  <Switch id={`alert-switch-${k}`} label={ALERT_LABEL[k].label} checked={draft.alerts[k]} onChange={(v) => setDraft({ ...draft, alerts: { ...draft.alerts, [k]: v } })} />
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      )}
    </>
  );
}
