"use client";
import { useQueryClient } from "@tanstack/react-query";
import { Droplets, Flame, Footprints, Heart, Salad, Scale, Watch } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { useHealthStatus } from "@/components/health/use-health-status";
import { Button, Card, PageHeader, Section, Skeleton, Switch } from "@/components/ui/primitives";
import { errorMessage, haptic } from "@/lib/client/api";
import { useMe } from "@/lib/client/hooks";
import { NATIVE } from "@/lib/native/flag";
import { HEALTH_KINDS, type HealthKind, type NativeHealthState } from "@/lib/native/health";
import { native } from "@/lib/native/native";
import { formatDistanceToNowStrict } from "date-fns";

const READ: Array<{ kind: HealthKind; icon: ReactNode; title: string; body: string }> = [
  { kind: "readWorkouts", icon: <Watch className="h-5 w-5" />, title: "Workouts", body: "From Apple Watch and other apps" },
  { kind: "readEnergy", icon: <Flame className="h-5 w-5" />, title: "Active energy", body: "Adjusts your calorie goal on active days" },
  { kind: "readSteps", icon: <Footprints className="h-5 w-5" />, title: "Steps", body: "Shown with your daily activity" },
  { kind: "readWeight", icon: <Scale className="h-5 w-5" />, title: "Weight", body: "From a smart scale or other apps" },
];
const WRITE: typeof READ = [
  { kind: "writeMeals", icon: <Salad className="h-5 w-5" />, title: "Meals", body: "Calories, macros and nutrients" },
  { kind: "writeWater", icon: <Droplets className="h-5 w-5" />, title: "Water", body: "Each glass you log" },
  { kind: "writeWeight", icon: <Scale className="h-5 w-5" />, title: "Weight", body: "Weigh-ins you enter here" },
];

/** Apple Health in the iPhone app. The website keeps its own page for the older Shortcut. */
export default function IphoneHealthPage() {
  const me = useMe();
  const qc = useQueryClient();
  const router = useRouter();
  const status = useHealthStatus();
  const userId = me.data?.profile.id;
  const [state, setState] = useState<NativeHealthState | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (userId) setState(await (await native()).Health.status({ userId }));
  }, [userId]);
  useEffect(() => {
    if (!NATIVE) return router.replace("/profile/integrations");
    if (!userId) return;
    let handle: { remove: () => Promise<void> } | undefined;
    const changed = () => {
      void load();
      void qc.invalidateQueries({ queryKey: ["health-status"] });
    };
    void load().catch(() => setState({ available: false, on: [], refused: [], lastSync: null, error: null }));
    void native().then(async ({ Health }) => (handle = await Health.addListener("changed", changed)));
    const back = () => document.visibilityState === "visible" && void load();
    document.addEventListener("visibilitychange", back);
    return () => {
      void handle?.remove();
      document.removeEventListener("visibilitychange", back);
    };
  }, [userId, load, qc, router]);

  if (!state || !userId) return <Skeleton className="m-4 h-96" />;
  const choose = async (on: HealthKind[]) => {
    setBusy(true);
    const before = state;
    setState({ ...state, on });
    try {
      setState(await (await native()).Health.choose({ userId, on }));
    } catch (e) {
      setState(before);
      toast.error(errorMessage(e));
    }
    setBusy(false);
  };
  const toggle = (k: HealthKind) => (v: boolean) => {
    haptic("select");
    void choose(v ? [...state.on, k] : state.on.filter((x) => x !== k));
  };
  const apple = status.data?.integrations.find((i) => i.provider === "apple_health");
  const shortcut = apple && apple.method !== "native" && (apple.status === "connected" || apple.status === "error");
  const reading = state.on.some((k) => k.startsWith("read"));
  const writing = state.on.some((k) => k.startsWith("write"));

  const rows = (list: typeof READ) => (
    <Card className="divide-y divide-line">
      {list.map((r) => (
        <div key={r.kind} className="flex min-h-[60px] items-center gap-3 px-4 py-2.5">
          <span className="text-[#ff2d55]" aria-hidden>
            {r.icon}
          </span>
          <div className="min-w-0 flex-1">
            <div className="font-medium">{r.title}</div>
            <div className="text-[13px] text-fg-muted">{state.refused.includes(r.kind) ? "Off in Apple Health. See below to allow it." : r.body}</div>
          </div>
          <Switch checked={state.on.includes(r.kind)} onChange={toggle(r.kind)} disabled={busy} label={`${r.title}: ${r.kind.startsWith("read") ? "read from" : "save to"} Apple Health`} />
        </div>
      ))}
    </Card>
  );

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="Apple Health" back="/profile/integrations" />
      <div className="space-y-5 px-4 pb-8">
        {!state.available ? (
          <Card className="p-4 text-sm text-fg-muted">Apple Health isn&apos;t available on this device.</Card>
        ) : (
          <>
            {!state.on.length && (
              <Card className="space-y-3 p-5 text-center">
                <Heart className="mx-auto h-10 w-10 fill-[#ff2d55] text-[#ff2d55]" aria-hidden />
                <h2 className="font-display text-xl font-bold">Connect Apple Health</h2>
                <p className="text-sm text-fg-muted">Bring in your weight, workouts, steps and active energy, and save the food and water you log. You choose each type, and Apple asks you to confirm next.</p>
                {shortcut && <p className="rounded-2xl bg-muted p-3 text-sm">This replaces your Apple Health Shortcut. Your history stays, and nothing is counted twice. You can then delete the “Point &amp; Eat Health Sync” automation in the Shortcuts app.</p>}
                <Button size="lg" className="w-full" loading={busy} onClick={() => void choose([...HEALTH_KINDS])}>
                  Continue
                </Button>
              </Card>
            )}
            <Section title="Read from Apple Health">{rows(READ)}</Section>
            <Section title="Save to Apple Health">{rows(WRITE)}</Section>
            {state.on.length > 0 && (
              <Card className="space-y-3 p-4 text-sm">
                <div className="flex items-center justify-between gap-3">
                  <span className={state.error ? "text-warning" : "text-fg-muted"}>{state.error ?? (state.lastSync ? `Last synced ${formatDistanceToNowStrict(new Date(state.lastSync))} ago` : "Syncing…")}</span>
                  <Button variant="secondary" className="h-11 shrink-0" onClick={() => void native().then(({ Health }) => Health.sync())}>
                    Sync now
                  </Button>
                </div>
                {reading && <p className="text-fg-muted">Nothing showing up? There may be no data yet, or reading may be off. For your privacy, Apple doesn&apos;t tell apps which. To check, open the Health app, tap your picture, then Apps → Point &amp; Eat.</p>}
                {!reading && state.refused.length > 0 && <p className="text-fg-muted">To allow saving, open the Health app, tap your picture, then Apps → Point &amp; Eat.</p>}
              </Card>
            )}
            <p className="px-1 text-[13px] text-fg-muted">
              Using Garmin or Strava too? The same workout is counted once. Health data is never used for advertising. The coach and weekly summary use your totals only if you&apos;ve allowed AI. Garmin and Strava data is never written to Apple Health.
            </p>
            {writing && (
              <Button
                variant="ghost"
                className="w-full text-danger"
                onClick={async () => {
                  if (!window.confirm("Remove every meal, water and weight entry Point & Eat has added to Apple Health? Your Point & Eat log isn't affected.")) return;
                  try {
                    setState(await (await native()).Health.removeWritten({ userId }));
                    toast.success("Removed from Apple Health");
                  } catch (e) {
                    toast.error(errorMessage(e));
                  }
                }}
              >
                Remove Point &amp; Eat data from Apple Health
              </Button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
