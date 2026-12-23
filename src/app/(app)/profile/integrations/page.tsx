"use client";
import { NATIVE } from "@/lib/native/flag";
import { native } from "@/lib/native/native";
import { useQueryClient } from "@tanstack/react-query";
import { useHealthStatus, type HealthStatus } from "@/components/health/use-health-status";
import { formatDistanceToNowStrict } from "date-fns";
import { Activity, ChevronDown, Dumbbell, Heart, RefreshCw, Watch } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { runShortcutUrl } from "@/components/home/health-cards";
import { STRAVA_ORANGE } from "@/components/health/strava-brand";
import { Button, Card, cn, Field, Input, PageHeader, Section, Segmented, Skeleton, Switch, Tag } from "@/components/ui/primitives";
import { Sheet } from "@/components/ui/sheet";
import { DEFAULT_ACTIVITY_SETTINGS, EAT_BACK_PRESETS, normalizeSettings, settingsForDate, suggestBaseline, suggestEatBack, type ActivitySettings } from "@/lib/activity/adjust";
import { api, errorMessage } from "@/lib/client/api";
import { useDay, useMe } from "@/lib/client/hooks";
import { dayAdjustment } from "@/lib/client/use-adjustment";
import { todayIn } from "@/lib/dates";

const ago = (iso: string | null) => (iso ? `${formatDistanceToNowStrict(new Date(iso))} ago` : "never");

export default function IntegrationsPage() {
  const me = useMe();
  const st = useHealthStatus();
  const qc = useQueryClient();
  const router = useRouter();
  const [manage, setManage] = useState<"garmin" | "apple_health" | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [stravaSyncing, setStravaSyncing] = useState(false);
  // Each iPhone is connected by itself; the server only knows that one of them is.
  const [healthHere, setHealthHere] = useState(false);
  const userId = me.data?.profile.id;
  useEffect(() => {
    if (!NATIVE || !userId) return;
    void native()
      .then((p) => p.Health.status({ userId }))
      .then((h) => setHealthHere(h.on.length > 0))
      .catch(() => undefined);
  }, [userId]);
  if (!st.data || !me.data) return <Skeleton className="m-4 h-96" />;
  const apple = st.data.integrations.find((i) => i.provider === "apple_health");
  const garmin = st.data.integrations.find((i) => i.provider === "garmin");
  const strava = st.data.integrations.find((i) => i.provider === "strava");
  const connected = (i?: { status: string }) => i && (i.status === "connected" || i.status === "error");
  // Strava replaces the Apple Health Shortcut once it's verified working (for this user, or app-wide by the owner).
  const stravaWorking = strava?.status === "connected" && Boolean(strava.last_success_at);
  const appleLegacy = st.data.appleHealthRetired || stravaWorking;
  const showApple = connected(apple) || apple?.status === "pending" || !st.data.appleHealthRetired;

  const syncStrava = async () => {
    setStravaSyncing(true);
    try {
      await api("/api/strava/sync", { method: "POST", json: { days: 7 } });
      toast.success("Strava synced");
      qc.invalidateQueries({ queryKey: ["health-status"] });
      qc.invalidateQueries({ queryKey: ["day"] });
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setStravaSyncing(false);
  };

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
        <p className="px-1 text-sm text-fg-muted">Connecting a watch is optional. Point & Eat works great with manually planned and logged workouts too.</p>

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
          {/* Nothing unfinished is shown in the iPhone app. */}
          {(!NATIVE || st.data.strava.available) && (
          <IntegrationCard
            icon={<Activity className="h-6 w-6" />}
            tint="text-white"
            tintStyle={{ background: STRAVA_ORANGE }}
            title="Strava"
            desc={st.data.strava.available ? "Recommended for Apple Watch. Workouts sync automatically through Strava. No shortcuts to run." : "Recommended for Apple Watch. Not available yet."}
            status={strava?.status === "disconnected" ? undefined : strava}
            onPrimary={connected(strava) && st.data.strava.available ? syncStrava : undefined}
            primaryHref={connected(strava) ? undefined : "/profile/integrations/strava"}
            primaryLabel={connected(strava) ? "Sync now" : st.data.strava.available ? "Connect" : "Learn more"}
            busy={stravaSyncing}
            onManage={() => router.push("/profile/integrations/strava")}
            testId="strava-card"
          />
          )}
          {/* The iPhone app reads Apple Health itself, so it never needs the Shortcut. */}
          {NATIVE && (
            <IntegrationCard
              icon={<Heart className="h-6 w-6 fill-current" />}
              tint="bg-[#ff2d55]/10 text-[#ff2d55]"
              title="Apple Health"
              desc="Weight, workouts, steps and active energy in. Meals, water and weight out. You choose each one."
              status={healthHere && apple?.method === "native" ? apple : undefined}
              primaryHref="/profile/integrations/iphone-health"
              primaryLabel={healthHere ? "Settings" : "Connect"}
              testId="apple-native-card"
            />
          )}
          {!NATIVE && apple?.method === "native" && connected(apple) ? (
            <IntegrationCard icon={<Heart className="h-6 w-6 fill-current" />} tint="bg-[#ff2d55]/10 text-[#ff2d55]" title="Apple Health" desc="Synced by the Point & Eat iPhone app. Change what's shared in the app, under Integrations." status={apple} primaryLabel="Connected" onManage={() => setManage("apple_health")} />
          ) : !NATIVE && showApple && (
            <IntegrationCard
              icon={<Heart className="h-6 w-6 fill-current" />}
              tint="bg-[#ff2d55]/10 text-[#ff2d55]"
              title={appleLegacy ? "Apple Health (Shortcut)" : "Apple Health"}
              desc={appleLegacy ? "The older Shortcut-based sync. Strava now handles Apple Watch workouts automatically; your past Apple Health records stay in Point & Eat." : "Automatically sync activity and calories burned from your Apple Watch and iPhone."}
              status={apple}
              primaryHref={connected(apple) ? runShortcutUrl() : "/profile/integrations/apple-health"}
              primaryLabel={connected(apple) ? "Sync now" : "Set up"}
              onManage={() => setManage("apple_health")}
              legacy={appleLegacy}
            />
          )}
          {!NATIVE && stravaWorking && connected(apple) && apple?.method !== "native" && (
            <div className="rounded-2xl border border-primary/25 bg-primary-soft/40 p-3 text-sm" data-testid="apple-retire-hint">
              <div className="font-semibold">Strava is working, so you can retire the Shortcut</div>
              <p className="text-xs text-fg-muted">Disconnect Apple Health (keep its history) and delete the “Point & Eat Health Sync” shortcut and its automation on your iPhone. Then set Strava as your activity source below.</p>
            </div>
          )}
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
  tintStyle,
  title,
  desc,
  status,
  primaryHref,
  onPrimary,
  primaryLabel,
  busy,
  onManage,
  extra,
  legacy,
  testId,
}: {
  icon: React.ReactNode;
  tint: string;
  tintStyle?: React.CSSProperties;
  legacy?: boolean;
  testId?: string;
  title: string;
  desc: string;
  status?: HealthStatus["integrations"][number];
  primaryHref?: string;
  onPrimary?: () => void;
  primaryLabel: string;
  busy?: boolean;
  /** Left out when the main button already opens the settings. */
  onManage?: () => void;
  extra?: string;
}) {
  const s = status?.status;
  const live = s === "connected" || s === "error";
  return (
    <Card className="space-y-3 p-4" data-testid={testId}>
      <div className="flex items-start gap-3">
        <span className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl", tint)} style={tintStyle}>
          {icon}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="font-semibold">{title}</span>
            {s === "connected" && <Tag tone="success">Connected</Tag>}
            {s === "error" && <Tag tone="warning">Needs attention</Tag>}
            {s === "pending" && <Tag>Setting up</Tag>}
            {legacy && <Tag>Legacy</Tag>}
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
            {live && onManage && <RefreshCw className="h-4 w-4" />} {primaryLabel}
          </a>
        )}
        {onManage && (live || s === "pending") && (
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
      {(provider === "garmin" || !NATIVE) && <Link href={provider === "garmin" ? "/profile/integrations/garmin" : "/profile/integrations/apple-health"} className="block rounded-2xl bg-muted px-4 py-3 text-sm font-semibold">
        {provider === "garmin" ? "Reconnect / replace key" : "Set up again or troubleshoot"}
      </Link>}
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
      ["me", "health-status", "day", "health-score", "achievements", "activity-history", "progress"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      toast.success("Saved. Applies from today. Past days keep their settings.");
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setSaving(false);
  };

  const set = (patch: Partial<ActivitySettings>) => setS({ ...s, ...patch });
  const has = (p: string) => status.integrations.some((i) => i.provider === p && i.status !== "disconnected");
  const sourceOptions: Array<{ value: ActivitySettings["primary_source"]; label: string }> = [
    ...(
      [
        { value: "garmin", label: "Garmin" },
        { value: "strava", label: "Strava" },
        { value: "apple_health", label: "Apple Health" },
      ] as const
    ).filter((o) => has(o.value) || s.primary_source === o.value),
    { value: "manual", label: "Manual" },
  ];
  const num = (v: string) => Number(v.replace(/\D/g, "")) || 0;
  const macrosOn = s.macro_mode !== "calories";
  const adjusting = s.mode !== "fixed";
  const usesPct = adjusting;
  const MODES = [
    ["wearable", "Automatic", "Recommended for connected watches", "Uses all-day active calories from Garmin or Apple Health. If those aren't available (Strava only sends workouts), uses your workout calories instead."],
    ["manual", "Workout-based", null, "Uses completed workouts, imported from your watch or logged in Point & Eat, plus planned ones if you choose."],
    ["override", "Manual override", null, "Your goal only changes on days you enter extra activity calories yourself (from Home → activity breakdown)."],
    ["fixed", "Show activity only", null, "Activity is shown, but your calorie and macro goals stay the same every day."],
  ] as const;

  return (
    <Section title="Activity & nutrition">
      <Card className="space-y-5 p-4">
        <Field label="Primary activity source" hint={`Only one source counts for calories burned, so nothing is counted twice (Garmin workouts can also appear in Strava and Apple Health).${s.primary_source === "strava" ? " Strava provides workouts, not all-day activity, so Point & Eat adjusts from your workout calories." : ""}`}>
          <Segmented size="sm" value={s.primary_source} onChange={(v) => set({ primary_source: v, mode: v === "manual" && s.mode === "wearable" ? "manual" : s.mode })} options={sourceOptions} />
        </Field>

        <Field label="How should activity change your goals?">
          <div className="space-y-2" role="radiogroup">
            {MODES.filter(([v]) => !(v === "wearable" && s.primary_source === "manual")).map(([v, title, badge, d]) => (
              <button key={v} role="radio" onClick={() => set({ mode: v, eat_back_pct: s.mode === "fixed" && v !== "fixed" ? eatSuggestion : s.eat_back_pct })} className={cn("w-full rounded-2xl border p-3 text-left", s.mode === v ? "border-primary ring-4 ring-primary/15" : "border-line")} aria-checked={s.mode === v}>
                <div className="flex flex-wrap items-center gap-2 font-semibold">
                  {title}
                  {badge && <Tag tone="primary">{badge}</Tag>}
                </div>
                <div className="text-xs text-fg-muted">{d}</div>
              </button>
            ))}
          </div>
        </Field>

        {usesPct && (
          <Field label="How much of the extra calories to add back?" hint={`Watch and formula numbers can run high, so many people add back less than 100%. A starting point for your goal: ${eatSuggestion}%.`}>
            <div className="flex flex-wrap gap-2">
              {EAT_BACK_PRESETS.map((p) => (
                <button key={p.value} onClick={() => set({ eat_back_pct: p.value })} className={cn("rounded-full px-3 py-1.5 text-sm", s.eat_back_pct === p.value ? "bg-primary text-white" : "bg-muted")}>
                  {p.value}%
                </button>
              ))}
              <div className="flex items-center gap-1">
                <Input className="h-9 w-20" inputMode="numeric" aria-label="Custom percentage" value={s.eat_back_pct} onChange={(e) => set({ eat_back_pct: Math.min(100, num(e.target.value)) })} />
                <span className="text-sm text-fg-muted">% custom</span>
              </div>
            </div>
          </Field>
        )}

        {(s.mode === "wearable" || s.mode === "manual") && (
          <>
            <label className="flex items-center justify-between gap-3 text-sm">
              <span>
                <span className="block font-medium">Count planned workouts ahead of time</span>
                <span className="block text-xs text-fg-muted">Eat for a planned run before you do it. Shown as “planned” until it&apos;s done, then replaced by the real workout.</span>
              </span>
              <Switch checked={s.planned_adjust} onChange={(v) => set({ planned_adjust: v })} label="Count planned workouts" />
            </label>

            <div className="space-y-2 rounded-2xl bg-muted p-3">
              <div className="text-sm font-semibold">Is some activity already in your base goal?</div>
              <p className="text-xs text-fg-muted">
                If your calorie goal was set with an activity level (like “moderately active”) or already assumes your usual workouts, that energy is already counted. Tell Point & Eat roughly how much, so it isn&apos;t added a second time. If your goal was set for a mostly sitting day, leave these at 0.
              </p>
              {s.mode === "wearable" && (
                <Field label="Daily active calories already included" htmlFor="baseline" hint={baselineSuggestion ? `Your goal used your activity level, which covers about ${baselineSuggestion} kcal/day.` : undefined}>
                  <div className="flex gap-2">
                    <Input id="baseline" inputMode="numeric" value={s.baseline_kcal} onChange={(e) => set({ baseline_kcal: num(e.target.value) })} />
                    {baselineSuggestion !== null && s.baseline_kcal !== baselineSuggestion && (
                      <Button variant="secondary" onClick={() => set({ baseline_kcal: baselineSuggestion })}>
                        Use {baselineSuggestion}
                      </Button>
                    )}
                  </div>
                </Field>
              )}
              <Field label="Workout calories already included (per day)" htmlFor="allowance" hint={s.mode === "wearable" ? "Used when Point & Eat falls back to workout calories." : "Workout calories up to this amount are treated as already in your goal."}>
                <Input id="allowance" inputMode="numeric" value={s.workout_allowance_kcal} onChange={(e) => set({ workout_allowance_kcal: num(e.target.value), base_includes: num(e.target.value) > 0 ? "includes_routine" : "excludes_workouts" })} />
              </Field>
            </div>
          </>
        )}

        {adjusting && (
          <>
            <label className="flex items-center justify-between gap-3 text-sm">
              <span>
                <span className="block font-medium">Adjust macros too</span>
                <span className="block text-xs text-fg-muted">Protein stays the same; extra calories go to carbs and fat.</span>
              </span>
              <Switch checked={macrosOn} onChange={(v) => set(v ? { macro_mode: "carbs_fats", carb_pct: 70, fat_pct: 30, protein_pct: 0 } : { macro_mode: "calories" })} label="Adjust macros" />
            </label>

            <button onClick={() => setAdvanced((a) => !a)} className="flex w-full items-center justify-between rounded-2xl bg-muted px-4 py-3 text-sm font-semibold" aria-expanded={advanced}>
              Advanced <ChevronDown className={cn("h-4 w-4 transition", advanced && "rotate-180")} />
            </button>
            {advanced && (
              <div className="space-y-4">
                <Field label="Daily maximum adjustment (kcal, optional)" htmlFor="maxadj">
                  <Input id="maxadj" inputMode="numeric" placeholder="No limit" value={s.max_adjust_kcal ?? ""} onChange={(e) => set({ max_adjust_kcal: e.target.value === "" ? null : num(e.target.value) })} />
                </Field>
                {macrosOn && (
                  <Field label="Where extra calories go">
                    <Segmented
                      size="sm"
                      value={s.macro_mode === "carbs" ? "carbs" : s.macro_mode === "custom" ? "custom" : "carbs_fats"}
                      onChange={(v) => set({ macro_mode: v, ...(v === "carbs_fats" ? { carb_pct: 70, fat_pct: 30, protein_pct: 0 } : {}) })}
                      options={[
                        { value: "carbs_fats", label: "70% carbs · 30% fat" },
                        { value: "carbs", label: "All carbs" },
                        { value: "custom", label: "Custom" },
                      ]}
                    />
                  </Field>
                )}
                {s.macro_mode === "custom" && (
                  <div className="grid grid-cols-3 gap-2">
                    <Field label="Protein %" htmlFor="pp">
                      <Input id="pp" inputMode="numeric" value={s.protein_pct ?? 0} onChange={(e) => set({ protein_pct: num(e.target.value) })} />
                    </Field>
                    <Field label="Carbs %" htmlFor="cp">
                      <Input id="cp" inputMode="numeric" value={s.carb_pct} onChange={(e) => set({ carb_pct: num(e.target.value) })} />
                    </Field>
                    <Field label="Fat %" htmlFor="fp">
                      <Input id="fp" inputMode="numeric" value={s.fat_pct} onChange={(e) => set({ fat_pct: num(e.target.value) })} />
                    </Field>
                  </div>
                )}
              </div>
            )}
          </>
        )}

        <SettingsPreview s={s} today={today} />

        <Button className="w-full" onClick={save} loading={saving}>
          Save activity settings
        </Button>
        <p className="text-xs text-fg-subtle">Point & Eat never lowers your goal because you were inactive, and never changes your base targets. Estimates aren&apos;t exact, so adjust if your progress suggests otherwise.</p>
      </Card>
    </Section>
  );
}

/** Live preview: today's real data run through the unsaved settings. */
function SettingsPreview({ s, today }: { s: ActivitySettings; today: string }) {
  const me = useMe();
  const day = useDay(today);
  if (!me.data || !day.data) return null;
  const draft = { ...me.data, activitySettings: [{ ...s, effective_from: today }] };
  const a = dayAdjustment(draft, day.data, today);
  if (!a) return null;
  const real = a.detail.eligibleProjected > 0 || a.detail.activeKcal !== null || a.detail.workouts.length > 0;
  // With no activity yet today, show a clearly labelled example (1,000 kcal of exercise).
  const eligible = real ? a.detail.eligibleProjected : s.mode === "fixed" ? 0 : 1000;
  const pct = s.mode === "fixed" ? 0 : s.eat_back_pct;
  let extra = real ? a.total : Math.round(eligible * (pct / 100));
  if (!real && s.max_adjust_kcal !== null) extra = Math.min(extra, s.max_adjust_kcal);
  const row = (l: string, v: string, strong = false) => (
    <div className="flex justify-between text-sm">
      <span className="text-fg-muted">{l}</span>
      <span className={cn("tabular", strong && "font-bold")}>{v}</span>
    </div>
  );
  return (
    <div className="space-y-1 rounded-2xl border border-primary/25 bg-primary-soft/40 p-3" data-testid="settings-preview">
      <div className="mb-1 text-sm font-semibold">{real ? "Today with these settings" : "Example (no activity yet today)"}</div>
      {row("Base calorie goal", `${a.base.calories.toLocaleString()} kcal`)}
      {row(real ? "Eligible exercise calories" : "Example exercise calories", `${Math.round(eligible).toLocaleString()} kcal`)}
      {row("Add-back percentage", `${pct}%`)}
      {row("Extra allowance", `+${extra.toLocaleString()} kcal`)}
      {row("Adjusted calorie goal", `${(a.base.calories + extra).toLocaleString()} kcal`, true)}
      {real && a.planned > 0 && <p className="text-xs text-fg-muted">Includes +{a.planned} from planned workouts (provisional).</p>}
      {real && s.mode === "override" && <p className="text-xs text-fg-muted">Override mode only changes days where you enter activity calories.</p>}
    </div>
  );
}
