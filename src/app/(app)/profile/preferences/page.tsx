"use client";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { applyTheme } from "@/components/providers";
import { Card, Field, PageHeader, Segmented, Select, Skeleton, Switch } from "@/components/ui/primitives";

import { api, errorMessage } from "@/lib/client/api";
import { useMe, type MeResponse } from "@/lib/client/hooks";

const ZONES = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : ["America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles", "UTC"];

export default function PreferencesPage() {
  const me = useMe();
  const qc = useQueryClient();
  if (!me.data) return <Skeleton className="m-4 h-64" />;
  const p = me.data.profile;

  const patch = async (body: Record<string, unknown>) => {
    qc.setQueryData<MeResponse>(["me"], (old) => (old ? { ...old, profile: { ...old.profile, ...body, preferences: { ...old.profile.preferences, ...((body.preferences as object) ?? {}) } } } : old));
    try {
      await api("/api/me", { method: "PATCH", json: body });
      qc.invalidateQueries({ queryKey: ["me"] });
      qc.invalidateQueries({ queryKey: ["day"] });
    } catch (e) {
      toast.error(errorMessage(e));
      qc.invalidateQueries({ queryKey: ["me"] });
    }
  };

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="Preferences" back="/profile" />
      <div className="space-y-4 px-4">
        <Card className="space-y-4 p-4">
          <Field label="Appearance">
            <Segmented
              value={p.theme}
              onChange={(v) => {
                applyTheme(v);
                void patch({ theme: v });
              }}
              options={[{ value: "system", label: "System" }, { value: "light", label: "Light" }, { value: "dark", label: "Dark" }]}
            />
          </Field>
          <Field label="Units">
            <Segmented value={p.units} onChange={(v) => patch({ units: v })} options={[{ value: "imperial", label: "Imperial (lb, fl oz)" }, { value: "metric", label: "Metric (kg, ml)" }]} />
          </Field>
          <Field label="Time zone" hint="Used to decide which day a meal belongs to.">
            <Select value={p.timezone} onChange={(e) => patch({ timezone: e.target.value })}>
              {!ZONES.includes(p.timezone) && <option value={p.timezone}>{p.timezone}</option>}
              {ZONES.map((z) => (
                <option key={z} value={z}>
                  {z.replace(/_/g, " ")}
                </option>
              ))}
            </Select>
          </Field>
          <button className="text-sm font-semibold text-primary" onClick={() => patch({ timezone: Intl.DateTimeFormat().resolvedOptions().timeZone })}>
            Use this device&apos;s time zone
          </button>
        </Card>
        <Card className="space-y-4 p-4">
          <Field label="Home cards show">
            <Segmented value={p.preferences.calorieDisplay ?? "remaining"} onChange={(v) => patch({ preferences: { calorieDisplay: v } })} options={[{ value: "remaining", label: "Remaining" }, { value: "consumed", label: "Eaten" }]} />
          </Field>
          <ToggleRow label="Show Point & Eat Health Score" checked={p.preferences.healthScore !== false} onChange={(v) => patch({ preferences: { healthScore: v } })} />
          <ToggleRow label="Daily workout check-in" checked={p.preferences.workoutCheckin !== false} onChange={(v) => patch({ preferences: { workoutCheckin: v } })} />
          <ToggleRow label="Weight card on Home" checked={p.preferences.weightCard !== false} onChange={(v) => patch({ preferences: { weightCard: v } })} />
          <Field label="The + button opens">
            <Segmented value={p.preferences.logButtonAction ?? "sheet"} onChange={(v) => patch({ preferences: { logButtonAction: v } })} options={[{ value: "sheet", label: "Logging options" }, { value: "camera", label: "Camera directly" }]} />
          </Field>
        </Card>
      </div>
    </div>
  );
}

function ToggleRow({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center justify-between gap-3 text-[15px]">
      <span>{label}</span>
      <Switch checked={checked} onChange={onChange} label={label} />
    </label>
  );
}
