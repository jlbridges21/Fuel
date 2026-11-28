"use client";
import { useQueryClient } from "@tanstack/react-query";
import { useHealthStatus, type HealthStatus } from "@/components/health/use-health-status";
import { formatDistanceToNowStrict } from "date-fns";
import { ChevronDown, Dumbbell, Heart, RefreshCw, Watch } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { runShortcutUrl } from "@/components/home/health-cards";
import { Button, Card, cn, Field, Input, PageHeader, Section, Segmented, Skeleton, Switch, Tag } from "@/components/ui/primitives";
import { Sheet } from "@/components/ui/sheet";
import { DEFAULT_ACTIVITY_SETTINGS, EAT_BACK_PRESETS, normalizeSettings, settingsForDate, suggestBaseline, suggestEatBack, type ActivitySettings } from "@/lib/activity/adjust";
import { api, errorMessage } from "@/lib/client/api";
import { useMe } from "@/lib/client/hooks";
import { todayIn } from "@/lib/dates";

const ago = (iso: string | null) => (iso ? `${formatDistanceToNowStrict(new Date(iso))} ago` : "never");

export default function IntegrationsPage() {
  const me = useMe();
  const st = useHealthStatus();
  const qc = useQueryClient();
  const [manage, setManage] = useState<"garmin" | "apple_health" | null>(null);
  const [syncing, setSyncing] = useState(false);
  if (!st.data || !me.data) return <Skeleton className="m-4 h-96" />;
  const apple = st.data.integrations.find((i) => i.provider === "apple_health");
  const garmin = st.data.integrations.find((i) => i.provider === "garmin");
  const connected = (i?: { status: string }) => i && (i.status === "connected" || i.status === "error");

  const syncGarmin = async () => {
    setSyncing(true);
    try {
      await api("/api/health/garmin/sync", { method: "POST", json: { days: 7 } });
      toast.success("Garmin synced");
      qc.invalidateQueries({ queryKey: ["health-status"] });
      qc.invalidateQueries({ queryKey: ["day"] });
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setSyncing(false);
  };

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="Integrations & activity" back="/profile" />
      <div className="space-y-5 px-4 pb-10">
        <p className="px-1 text-sm text-fg-muted">Connecting a watch is optional. Fuel works great with manually planned and logged workouts too.</p>

        <Section title="Connected apps">
          <IntegrationCard
            icon={<Watch className="h-6 w-6" />}
            tint="bg-[#007dc3]/10 text-[#007dc3] dark:text-sky-300"
            title="Garmin Connect"
            desc="Automatically sync calories burned, activity, steps and workouts from your Garmin watch."
            status={garmin}
            onPrimary={connected(garmin) ? syncGarmin : undefined}
            primaryHref={connected(garmin) ? undefined : "/profile/integrations/garmin"}
            primaryLabel={connected(garmin) ? "Sync now" : "Connect"}
            busy={syncing}
            onManage={() => setManage("garmin")}
            extra={garmin?.credential_expires_at ? `Key expires ${new Date(garmin.credential_expires_at).toLocaleDateString()}` : undefined}
          />
          <IntegrationCard
            icon={<Heart className="h-6 w-6 fill-current" />}
            tint="bg-[#ff2d55]/10 text-[#ff2d55]"
            title="Apple Health"
            desc="Automatically sync activity and calories burned from your Apple Watch and iPhone."
            status={apple}
            primaryHref={connected(apple) ? runShortcutUrl() : "/profile/integrations/apple-health"}
            primaryLabel={connected(apple) ? "Sync now" : "Set up"}
            onManage={() => setManage("apple_health")}
          />
          <Card className="flex items-start gap-3 p-4">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-success/10 text-success">
              <Dumbbell className="h-6 w-6" />
            </span>
            <div>
              <div className="font-semibold">Manual activity</div>
              <p className="text-sm text-fg-muted">Plan workouts, log exercises and adjust your nutrition goals without connecting a device. Always available.</p>
            </div>
          </Card>
        </Section>

        <ActivitySettingsForm status={st.data} />
      </div>

      <Sheet open={Boolean(manage)} onOpenChange={(o) => !o && setManage(null)} title={manage === "garmin" ? "Garmin Connect" : "Apple Health"}>
        {manage && <ManageConnection provider={manage} status={st.data} onDone={() => setManage(null)} />}
      </Sheet>
    </div>
  );
}

function IntegrationCard({
  icon,
  tint,
  title,
  desc,
  status,
  primaryHref,
  onPrimary,
  primaryLabel,
  busy,
  onManage,
  extra,
}: {
  icon: React.ReactNode;
  tint: string;
  title: string;
  desc: string;
  status?: HealthStatus["integrations"][number];
  primaryHref?: string;
  onPrimary?: () => void;
  primaryLabel: string;
  busy?: boolean;
  onManage: () => void;
  extra?: string;
}) {
  const s = status?.status;
  const live = s === "connected" || s === "error";
  return (
    <Card className="space-y-3 p-4">
      <div className="flex items-start gap-3">
        <span className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl", tint)}>{icon}</span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="font-semibold">{title}</span>
            {s === "connected" && <Tag tone="success">Connected</Tag>}
            {s === "error" && <Tag tone="warning">Needs attention</Tag>}
            {s === "pending" && <Tag>Setting up</Tag>}
          </div>
          <p className="text-sm text-fg-muted">{desc}</p>
          {live && <p className="mt-1 text-xs text-fg-subtle">Last sync {ago(status!.last_success_at)}{extra ? ` · ${extra}` : ""}</p>}
          {s === "error" && status?.last_error && <p className="mt-1 text-xs text-warning">{status.last_error}</p>}
        </div>
      </div>
      <div className="flex gap-2">
        {onPrimary ? (
          <Button size="sm" className="flex-1" onClick={onPrimary} loading={busy}>
            <RefreshCw className="h-4 w-4" /> {primaryLabel}
          </Button>
        ) : (
          <a href={primaryHref} className="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl bg-primary text-sm font-semibold text-white">
            {live && <RefreshCw className="h-4 w-4" />} {primaryLabel}
          </a>
        )}
        {(live || s === "pending") && (
          <Button size="sm" variant="secondary" onClick={onManage}>
            Manage
          </Button>
        )}
      </div>
    </Card>
  );
}

function ManageConnection({ provider, status, onDone }: { provider: "garmin" | "apple_health"; status: HealthStatus; onDone: () => void }) {
  const qc = useQueryClient();
  const [deleteData, setDeleteData] = useState(false);
  const integ = status.integrations.find((i) => i.provider === provider);
  const disconnect = async () => {
    try {
      await api(`/api/health/${provider}`, { method: "DELETE", json: { deleteData } });
      toast.success("Disconnected");
      ["health-status", "day", "me", "progress"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      onDone();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-muted p-3 text-sm">
        <div>Status: {integ?.status ?? "not connected"}</div>
        <div>Last successful sync: {ago(integ?.last_success_at ?? null)}</div>
      </div>
      {provider === "apple_health" && status.credentials.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm font-semibold">Paired devices</p>
          {status.credentials.map((c) => (
            <div key={c.id} className="flex items-center justify-between rounded-xl border border-line px-3 py-2 text-sm">
              <span>
                {c.device_label ?? "iPhone"} · key …{c.token_hint}
                <span className="block text-xs text-fg-muted">last used {ago(c.last_used_at)}</span>
              </span>
              <button
                className="text-xs font-semibold text-danger"
                onClick={async () => {
                  await api(`/api/health/credentials/${c.id}`, { method: "DELETE" }).catch((e) => toast.error(errorMessage(e)));
                  qc.invalidateQueries({ queryKey: ["health-status"] });
                }}
              >
                Revoke
              </button>
            </div>
          ))}
        </div>
      )}
      <Link href={provider === "garmin" ? "/profile/integrations/garmin" : "/profile/integrations/apple-health"} className="block rounded-2xl bg-muted px-4 py-3 text-sm font-semibold">
        {provider === "garmin" ? "Reconnect / replace key" : "Set up again or troubleshoot"}
      </Link>
      <label className="flex items-center justify-between gap-3 text-sm">
        <span>Also delete imported activity, workouts and weigh-ins from this source</span>
        <Switch checked={deleteData} onChange={setDeleteData} label="Delete imported data" />
      </label>
      <Button variant="danger" className="w-full" onClick={disconnect}>
        Disconnect
      </Button>
    </div>
  );
}

function ActivitySettingsForm({ status }: { status: HealthStatus }) {
  const me = useMe();
  const qc = useQueryClient();
  const today = todayIn(me.data!.profile.timezone);
  const current = settingsForDate(status.settings.map((s) => normalizeSettings(s)), today);
  const [s, setS] = useState<ActivitySettings>(current);
  const [advanced, setAdvanced] = useState(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => setS(current), [status.settings]); // eslint-disable-line react-hooks/exhaustive-deps
  const goals = me.data!.goals;
  const goalSource = goals[goals.length - 1]?.source;
  const baselineSuggestion = suggestBaseline(me.data!.health?.activity_level ?? null, goalSource);
  const eatSuggestion = suggestEatBack(me.data!.health?.goal ?? null);

  const save = async () => {
    setSaving(true);
    try {
      const { effective_from: _e, ...body } = s;
      void _e;
      const clean = { ...DEFAULT_ACTIVITY_SETTINGS, ...body } as Record<string, unknown>;
      delete clean.effective_from;
      for (const k of ["id", "user_id", "created_at"]) delete clean[k];
      await api("/api/activity/settings", { method: "PUT", json: clean });
      ["me", "health-status", "day", "health-score"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      toast.success("Saved — applies from today. Past days keep their settings.");
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setSaving(false);
  };

  return (
    <Section title="Activity & nutrition">
      <Card className="space-y-4 p-4">
        <Field label="Primary activity source" hint="Only one source is used for calories burned, so nothing is counted twice (Garmin data can also appear in Apple Health).">
          <Segmented
            size="sm"
            value={s.primary_source}
            onChange={(v) => setS({ ...s, primary_source: v, mode: v === "manual" && s.mode === "wearable" ? "manual" : v !== "manual" && s.mode === "manual" ? "wearable" : s.mode })}
            options={[
              { value: "garmin", label: "Garmin" },
              { value: "apple_health", label: "Apple Health" },
              { value: "manual", label: "Manual" },
            ]}
          />
        </Field>

        <Field label="Use activity to adjust my calorie goal?">
          <div className="space-y-2">
            {(
              [
                ["fixed", "Show activity only", "Your calorie and macro goals stay the same every day."],
                ["wearable", "Adjust from my watch", "Uses all-day active calories from your selected watch source."],
                ["manual", "Adjust from logged workouts", "Uses workouts you plan or log in Fuel — no watch needed."],
              ] as const
            ).map(([v, title, d]) => (
              <button key={v} onClick={() => setS({ ...s, mode: v, eat_back_pct: s.mode === "fixed" && v !== "fixed" ? eatSuggestion : s.eat_back_pct })} className={cn("w-full rounded-2xl border p-3 text-left", s.mode === v ? "border-primary ring-4 ring-primary/15" : "border-line")} aria-pressed={s.mode === v}>
                <div className="font-semibold">{title}</div>
                <div className="text-xs text-fg-muted">{d}</div>
              </button>
            ))}
          </div>
        </Field>

        {s.mode !== "fixed" && (
          <>
            <Field label="How much extra exercise energy to eat back?" hint={`Watch and formula estimates can be off. A starting point for your goal: ${eatSuggestion}%.`}>
              <div className="flex flex-wrap gap-2">
                {EAT_BACK_PRESETS.map((p) => (
                  <button key={p.value} onClick={() => setS({ ...s, eat_back_pct: p.value })} className={cn("rounded-full px-3 py-1.5 text-sm", s.eat_back_pct === p.value ? "bg-primary text-white" : "bg-muted")}>
                    {p.label} {p.value}%
                  </button>
                ))}
                <Input className="h-9 w-24" inputMode="numeric" aria-label="Custom percentage" value={s.eat_back_pct} onChange={(e) => setS({ ...s, eat_back_pct: Math.min(100, Number(e.target.value.replace(/\D/g, "")) || 0) })} />
              </div>
            </Field>

            {s.mode === "wearable" ? (
              <Field label="Active calories already in my base goal" hint={baselineSuggestion ? `Your goal was calculated with your activity level, which already covers about ${baselineSuggestion} kcal of daily activity. Only activity above this is added.` : "If your goal already accounts for normal daily movement, enter roughly how much (e.g. 300–600). Only activity above this is added."}>
                <div className="flex gap-2">
                  <Input inputMode="numeric" value={s.baseline_kcal} onChange={(e) => setS({ ...s, baseline_kcal: Number(e.target.value.replace(/\D/g, "")) || 0 })} />
                  {baselineSuggestion !== null && (
                    <Button variant="secondary" onClick={() => setS({ ...s, baseline_kcal: baselineSuggestion })}>
                      Use {baselineSuggestion}
                    </Button>
                  )}
                </div>
              </Field>
            ) : (
              <Field label="Does your base goal already include your workouts?">
                <Segmented
                  size="sm"
                  value={s.base_includes}
                  onChange={(v) => setS({ ...s, base_includes: v, workout_allowance_kcal: v === "excludes_workouts" ? 0 : s.workout_allowance_kcal })}
                  options={[
                    { value: "excludes_workouts", label: "No" },
                    { value: "includes_routine", label: "Yes, usual" },
                    { value: "unknown", label: "Not sure" },
                  ]}
                />
                {s.base_includes !== "excludes_workouts" && (
                  <div className="mt-2">
                    <Input inputMode="numeric" aria-label="Usual daily exercise already included" placeholder="kcal/day already included" value={s.workout_allowance_kcal} onChange={(e) => setS({ ...s, workout_allowance_kcal: Number(e.target.value.replace(/\D/g, "")) || 0 })} />
                    <p className="mt-1 text-xs text-fg-subtle">Workout calories up to this amount are treated as already in your goal. Leave 0 if unsure — then use a conservative eat-back percentage.</p>
                  </div>
                )}
              </Field>
            )}

            <label className="flex items-center justify-between gap-3 text-sm">
              <span>
                <span className="block font-medium">Count planned workouts ahead of time</span>
                <span className="block text-xs text-fg-muted">Eat for a planned run before you do it. Shown as “planned” until done.</span>
              </span>
              <Switch checked={s.planned_adjust} onChange={(v) => setS({ ...s, planned_adjust: v })} label="Planned workouts" />
            </label>

            <button onClick={() => setAdvanced((a) => !a)} className="flex w-full items-center justify-between rounded-2xl bg-muted px-4 py-3 text-sm font-semibold" aria-expanded={advanced}>
              Advanced <ChevronDown className={cn("h-4 w-4 transition", advanced && "rotate-180")} />
            </button>
            {advanced && (
              <div className="space-y-4">
                <Field label="Daily maximum adjustment (kcal, optional)" htmlFor="maxadj">
                  <Input id="maxadj" inputMode="numeric" placeholder="No limit" value={s.max_adjust_kcal ?? ""} onChange={(e) => setS({ ...s, max_adjust_kcal: e.target.value === "" ? null : Number(e.target.value.replace(/\D/g, "")) })} />
                </Field>
                <Field label="Where do the extra calories go?" hint="Protein stays the same.">
                  <Segmented
                    size="sm"
                    value={s.macro_mode}
                    onChange={(v) => setS({ ...s, macro_mode: v, ...(v === "carbs_fats" ? { carb_pct: 70, fat_pct: 30 } : {}) })}
                    options={[
                      { value: "calories", label: "Calories" },
                      { value: "carbs", label: "+ Carbs" },
                      { value: "carbs_fats", label: "+ Carbs & fat" },
                      { value: "custom", label: "Custom" },
                    ]}
                  />
                </Field>
                {s.macro_mode === "custom" && (
                  <div className="grid grid-cols-2 gap-2">
                    <Field label="Carbs %" htmlFor="cp">
                      <Input id="cp" inputMode="numeric" value={s.carb_pct} onChange={(e) => setS({ ...s, carb_pct: Number(e.target.value.replace(/\D/g, "")) || 0 })} />
                    </Field>
                    <Field label="Fat %" htmlFor="fp">
                      <Input id="fp" inputMode="numeric" value={s.fat_pct} onChange={(e) => setS({ ...s, fat_pct: Number(e.target.value.replace(/\D/g, "")) || 0 })} />
                    </Field>
                  </div>
                )}
              </div>
            )}
          </>
        )}
        <Button className="w-full" onClick={save} loading={saving}>
          Save activity settings
        </Button>
        <p className="text-xs text-fg-subtle">Fuel never lowers your goal because you were inactive, and never changes your base targets. Estimates aren&apos;t exact — adjust if your progress suggests otherwise.</p>
      </Card>
    </Section>
  );
}
