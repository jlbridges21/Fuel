"use client";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useOpsQuery } from "@/components/ops/context";
import { ErrorNote, OpsPageHeader, OwnerOnly, Panel } from "@/components/ops/ui";
import { Button, Field, Input, Skeleton } from "@/components/ui/primitives";
import { api, errorMessage } from "@/lib/client/api";
import type { OpsSettings } from "@/lib/ops/state";

interface Resp {
  settings: OpsSettings;
  sender: { from: string | null; replyTo: string | null; postalAddress: string | null };
}

function NumberField({ id, label, hint, value, onChange, min, max, step = 1, suffix }: { id: string; label: string; hint?: string; value: number; onChange: (n: number) => void; min: number; max: number; step?: number; suffix?: string }) {
  return (
    <Field label={label} htmlFor={id} hint={hint}>
      <div className="flex items-center gap-2">
        <Input id={id} type="number" inputMode="decimal" min={min} max={max} step={step} value={Number.isFinite(value) ? value : ""} onChange={(e) => onChange(Number(e.target.value))} className="max-w-32" />
        {suffix && <span className="text-sm text-fg-muted">{suffix}</span>}
      </div>
    </Field>
  );
}

export default function DefaultsPage() {
  const qc = useQueryClient();
  const q = useOpsQuery<Resp>(["ops-settings"], "/api/ops/settings");
  const [s, setS] = useState<OpsSettings | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- seed the form once data arrives
    if (q.data && !s) setS(q.data.settings);
  }, [q.data, s]);

  const save = async () => {
    if (!s) return;
    setSaving(true);
    try {
      await api("/api/ops/settings", { method: "PUT", json: s });
      toast.success("Defaults saved");
      qc.invalidateQueries({ queryKey: ["ops", "ops-settings"] });
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const pct = (f: number) => Math.round(f * 1000) / 10;
  return (
    <OwnerOnly what="sending and billing defaults">
      <OpsPageHeader
        title="Sending & billing defaults"
        actions={
          <Button size="sm" onClick={save} loading={saving} disabled={!s}>
            Save
          </Button>
        }
      />
      {q.error && <ErrorNote error={q.error} onRetry={() => q.refetch()} />}
      {!s || !q.data ? (
        <Skeleton className="h-96 w-full" />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <Panel title="Marketing frequency cap" description="Per user, rolling 7 days. Transactional messages (billing, receipts) are never capped.">
            <div className="grid gap-4 sm:grid-cols-2">
              <NumberField id="cap-email" label="Marketing emails" value={s.frequencyCap.marketingEmailsPer7d} min={0} max={50} onChange={(n) => setS({ ...s, frequencyCap: { ...s.frequencyCap, marketingEmailsPer7d: n } })} suffix="per 7 days" />
              <NumberField id="cap-push" label="Marketing pushes" value={s.frequencyCap.marketingPushPer7d} min={0} max={50} onChange={(n) => setS({ ...s, frequencyCap: { ...s.frequencyCap, marketingPushPer7d: n } })} suffix="per 7 days" />
              <NumberField id="cap-defer" label="Hold a capped message up to" hint="After this, the step is skipped and logged." value={s.frequencyCap.maxDeferDays} min={0} max={14} onChange={(n) => setS({ ...s, frequencyCap: { ...s.frequencyCap, maxDeferDays: n } })} suffix="days" />
            </div>
          </Panel>
          <Panel title="Quiet hours" description="Automations only send between these hours in each user's own time zone.">
            <div className="grid gap-4 sm:grid-cols-2">
              <NumberField id="qh-start" label="Start sending at" value={s.quietHours.startHour} min={0} max={23} onChange={(n) => setS({ ...s, quietHours: { ...s.quietHours, startHour: n } })} suffix=":00" />
              <NumberField id="qh-end" label="Stop sending at" value={s.quietHours.endHour} min={1} max={24} onChange={(n) => setS({ ...s, quietHours: { ...s.quietHours, endHour: n } })} suffix=":00" />
            </div>
          </Panel>
          <Panel title="Conversions" description="How long after a message a goal (e.g. converting to paid) still counts for that flow.">
            <NumberField id="conv" label="Conversion window" value={s.conversionWindowDays} min={1} max={90} onChange={(n) => setS({ ...s, conversionWindowDays: n })} suffix="days" />
          </Panel>
          <Panel title="Store fees" description="Commission taken by each store, used for net revenue. 15% applies under the App Store and Google Play small-business programs.">
            <div className="grid gap-4 sm:grid-cols-2">
              {(["app_store", "play_store", "stripe", "other"] as const).map((k) => (
                <NumberField
                  key={k}
                  id={`fee-${k}`}
                  label={{ app_store: "App Store", play_store: "Google Play", stripe: "Stripe (web)", other: "Other" }[k]}
                  value={pct(s.storeFees[k])}
                  min={0}
                  max={50}
                  step={0.1}
                  onChange={(n) => setS({ ...s, storeFees: { ...s.storeFees, [k]: n / 100 } })}
                  suffix="%"
                />
              ))}
            </div>
          </Panel>
          <Panel title="Alert thresholds" description="Used by the alerts each person can turn on in My notifications.">
            <div className="grid gap-4 sm:grid-cols-3">
              <NumberField id="al-ai" label="AI spend" value={s.alerts.aiBudgetPct} min={1} max={200} onChange={(n) => setS({ ...s, alerts: { ...s.alerts, aiBudgetPct: n } })} suffix="% of budget" />
              <NumberField id="al-err" label="Errors" value={s.alerts.errorsPerHour} min={1} max={100000} onChange={(n) => setS({ ...s, alerts: { ...s.alerts, errorsPerHour: n } })} suffix="per hour" />
              <NumberField id="al-ref" label="Refunds" value={s.alerts.refundsPerDay} min={1} max={1000} onChange={(n) => setS({ ...s, alerts: { ...s.alerts, refundsPerDay: n } })} suffix="per day" />
            </div>
          </Panel>
          <Panel title="Sender" description="Set in environment variables; shown here read-only.">
            <dl className="space-y-3 text-sm">
              <div>
                <dt className="text-xs text-fg-muted">From (EMAIL_FROM)</dt>
                <dd className="font-medium">{q.data.sender.from ?? <span className="text-warning">Not set</span>}</dd>
              </div>
              <div>
                <dt className="text-xs text-fg-muted">Reply-to (EMAIL_REPLY_TO)</dt>
                <dd className="font-medium">{q.data.sender.replyTo ?? <span className="text-fg-subtle">Not set</span>}</dd>
              </div>
              <div>
                <dt className="text-xs text-fg-muted">Marketing footer address (COMPANY_POSTAL_ADDRESS)</dt>
                <dd className="whitespace-pre-line font-medium">{q.data.sender.postalAddress ?? <span className="text-warning">Not set — marketing email is held until it is</span>}</dd>
              </div>
            </dl>
          </Panel>
        </div>
      )}
    </OwnerOnly>
  );
}
