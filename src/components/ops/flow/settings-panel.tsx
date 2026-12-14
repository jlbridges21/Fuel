"use client";
import { useId } from "react";
import { Field, Input, Segmented, Select, Switch, Textarea } from "@/components/ui/primitives";
import type { FlowSettings } from "@/lib/ops/automations/settings";
import { EventSelect, type PickerData } from "./node-panel";

export function SettingsPanel({
  name,
  description,
  settings,
  onName,
  onDescription,
  onChange,
  pickers,
  problems,
}: {
  name: string;
  description: string;
  settings: FlowSettings;
  onName: (v: string) => void;
  onDescription: (v: string) => void;
  onChange: (s: FlowSettings) => void;
  pickers: PickerData;
  problems: string[];
}) {
  const id = useId();
  const sm = "h-9 rounded-xl px-3 text-sm";
  return (
    <div className="space-y-5">
      {problems.length > 0 && (
        <ul className="space-y-1 rounded-xl border border-danger/30 bg-danger/10 px-3 py-2 text-xs">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
      <Field label="Name" htmlFor={`${id}-name`}>
        <Input id={`${id}-name`} value={name} maxLength={120} onChange={(e) => onName(e.target.value)} className={sm} />
      </Field>
      <Field label="Description" htmlFor={`${id}-desc`}>
        <Textarea id={`${id}-desc`} value={description} maxLength={1000} rows={2} onChange={(e) => onDescription(e.target.value)} className="text-sm" />
      </Field>

      <section className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor={`${id}-goal`} className="text-sm font-medium">
            Goal
          </label>
          <Switch id={`${id}-goal`} checked={!!settings.goal} onChange={(on) => onChange({ ...settings, goal: on ? { event: "trial_converted", window_days: 7 } : null })} />
        </div>
        <p className="text-xs text-fg-muted">When someone does the goal event within the window, they leave the flow as converted. Conversion rates per branch use it.</p>
        {settings.goal && (
          <div className="flex items-end gap-2">
            <Field label="Goal event" htmlFor={`${id}-ge`} className="flex-1">
              <EventSelect id={`${id}-ge`} value={settings.goal.event} onChange={(event) => onChange({ ...settings, goal: { ...settings.goal!, event } })} />
            </Field>
            <Field label="Within (days)" htmlFor={`${id}-gw`}>
              <Input
                id={`${id}-gw`}
                type="number"
                min={1}
                max={90}
                value={settings.goal.window_days}
                onChange={(e) => onChange({ ...settings, goal: { ...settings.goal!, window_days: Math.min(Math.max(Math.round(Number(e.target.value)) || 1, 1), 90) } })}
                className={`${sm} w-20`}
              />
            </Field>
          </div>
        )}
      </section>

      <section className="space-y-2">
        <div className="text-sm font-medium">Re-entry</div>
        <Segmented
          size="sm"
          value={settings.reentry.mode}
          onChange={(mode) => onChange({ ...settings, reentry: mode === "once" ? { mode } : { mode, days: settings.reentry.days ?? 30 } })}
          options={[
            { value: "once", label: "Once ever" },
            { value: "after_days", label: "Again after…" },
          ]}
        />
        {settings.reentry.mode === "after_days" && (
          <Field label="Days since their last entry" htmlFor={`${id}-rd`}>
            <Input
              id={`${id}-rd`}
              type="number"
              min={1}
              max={3650}
              value={settings.reentry.days ?? 30}
              onChange={(e) => onChange({ ...settings, reentry: { mode: "after_days", days: Math.min(Math.max(Math.round(Number(e.target.value)) || 1, 1), 3650) } })}
              className={`${sm} w-24`}
            />
          </Field>
        )}
      </section>

      <Field label="Audience (optional)" htmlFor={`${id}-aud`} hint="Only people in this segment enter when the trigger fires. Checked at entry with fresh facts.">
        <Select id={`${id}-aud`} value={settings.audience_segment_id ?? ""} onChange={(e) => onChange({ ...settings, audience_segment_id: e.target.value || null })} className={sm}>
          <option value="">Everyone who triggers it</option>
          {pickers.segments.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Select>
      </Field>

      <section className="space-y-1">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor={`${id}-caps`} className="text-sm font-medium">
            Apply marketing caps and quiet hours
          </label>
          <Switch id={`${id}-caps`} checked={settings.apply_caps} onChange={(apply_caps) => onChange({ ...settings, apply_caps })} />
        </div>
        <p className="text-xs text-fg-muted">
          On for marketing journeys: marketing sends wait for quiet hours and the weekly frequency cap (set in Settings), and are skipped if held too long. Turn off only for service messages such as billing.
        </p>
      </section>
    </div>
  );
}
