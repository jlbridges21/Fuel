"use client";
import Link from "next/link";
import { openWebsite } from "@/lib/native/open";
import { useQueryClient } from "@tanstack/react-query";
import { formatDistanceToNowStrict } from "date-fns";
import { CheckCircle2, ChevronDown, ExternalLink, Lock, RefreshCw, ShieldCheck, Watch } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { PoweredByStrava, STRAVA_ORANGE, StravaConnectButton } from "@/components/health/strava-brand";
import { useHealthStatus, type HealthStatus } from "@/components/health/use-health-status";
import { Button, Card, cn, PageHeader, Section, Skeleton, Switch, Tag } from "@/components/ui/primitives";
import { Sheet } from "@/components/ui/sheet";
import { normalizeSettings, settingsForDate } from "@/lib/activity/adjust";
import { api, errorMessage } from "@/lib/client/api";
import { useMe } from "@/lib/client/hooks";
import { todayIn } from "@/lib/dates";

const ERRORS: Record<string, string> = {
  denied: "Strava access wasn't granted, so nothing was connected.",
  scope: "Point & Eat needs permission to view your activities. Try again and leave “View data about your activities” checked.",
  state: "That Strava link expired. Tap Connect with Strava to try again.",
  in_use: "That Strava account is already connected to a different Point & Eat account.",
  not_configured: "Strava isn't available in Point & Eat yet.",
  rate_limited: "Strava is busy right now. Please try again in about 15 minutes.",
  unavailable: "Couldn't reach Strava. Please try again shortly.",
};

const isIos = () => typeof navigator !== "undefined" && /iPhone|iPad|iPod/.test(navigator.userAgent);
const ago = (iso: string | null) => (iso ? `${formatDistanceToNowStrict(new Date(iso))} ago` : "not yet");

export default function StravaPage() {
  return (
    <Suspense fallback={<Skeleton className="m-4 h-96" />}>
      <StravaInner />
    </Suspense>
  );
}

function StravaInner() {
  const st = useHealthStatus();
  const me = useMe();
  const qc = useQueryClient();
  const params = useSearchParams();
  const router = useRouter();
  const handled = useRef(false);
  const [waiting, setWaiting] = useState(false);

  // Coming back from Strava: confirm, then refresh while the first import runs in the background.
  useEffect(() => {
    if (handled.current) return;
    const ok = params.get("connected");
    const err = params.get("error");
    if (!ok && !err) return;
    handled.current = true;
    if (ok) {
      toast.success("Strava connected. Importing your recent workouts");
      setWaiting(true); // eslint-disable-line react-hooks/set-state-in-effect -- reacting to the OAuth return
      let n = 0;
      const t = setInterval(() => {
        ["health-status", "day", "me"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
        if (++n >= 6) {
          clearInterval(t);
          setWaiting(false);
        }
      }, 2500);
    } else if (err) toast.error(ERRORS[err] ?? "Couldn't connect Strava. Please try again.");
    router.replace("/profile/integrations/strava");
  }, [params, qc, router]);

  if (!st.data || !me.data) return <Skeleton className="m-4 h-96" />;
  const strava = st.data.integrations.find((i) => i.provider === "strava");
  const live = strava && (strava.status === "connected" || strava.status === "error");

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="Strava" back="/profile/integrations" />
      <div className="space-y-5 px-4 pb-10">
        {live ? <Connected status={st.data} integ={strava} waiting={waiting} /> : <Connect status={st.data} />}
        <AppleWatchGuide defaultOpen={!live} />
        <DataUse retentionDays={st.data.strava.retentionDays} />
        <div className="flex justify-center pt-2">
          <PoweredByStrava />
        </div>
      </div>
    </div>
  );
}

function Connect({ status }: { status: HealthStatus }) {
  const qc = useQueryClient();
  const [includePrivate, setIncludePrivate] = useState(false);
  const [busy, setBusy] = useState(false);
  const start = async () => {
    setBusy(true);
    try {
      const { url } = await api<{ url: string }>("/api/strava/connect", { method: "POST", json: { includePrivate, mobile: isIos() } });
      await openWebsite(url);
      setBusy(false);
      void qc.invalidateQueries({ queryKey: ["health-status"] });
    } catch (e) {
      toast.error(errorMessage(e));
      setBusy(false);
    }
  };
  return (
    <Card className="space-y-4 p-5">
      <div className="flex items-center gap-3">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-white" style={{ background: STRAVA_ORANGE }}>
          <Watch className="h-6 w-6" />
        </span>
        <div>
          <h1 className="font-display text-xl font-bold">Sync workouts from Strava</h1>
          <p className="text-sm text-fg-muted">Great for Apple Watch: record as usual, and workouts appear in Point & Eat automatically.</p>
        </div>
      </div>
      <ul className="space-y-2 text-sm">
        {["New workouts arrive on their own, with no shortcuts to run", `Your last ${Math.min(30, status.strava.retentionDays)} days of workouts are imported when you connect`, "Workout calories can raise your daily calorie and macro targets"].map((t) => (
          <li key={t} className="flex gap-2">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" /> {t}
          </li>
        ))}
      </ul>
      {status.strava.available ? (
        <>
          <label className="flex items-center justify-between gap-3 rounded-2xl bg-muted p-3 text-sm">
            <span>
              <span className="flex items-center gap-1.5 font-medium">
                <Lock className="h-3.5 w-3.5" /> Include private activities
              </span>
              <span className="block text-xs text-fg-muted">Workouts you set to “Only You” in Strava. Off: Point & Eat only sees activities visible to your followers or everyone.</span>
            </span>
            <Switch checked={includePrivate} onChange={setIncludePrivate} label="Include private activities" />
          </label>
          <StravaConnectButton onClick={start} loading={busy} />
          <p className="text-center text-xs text-fg-subtle">You&apos;ll approve access on Strava, then come right back. Point & Eat never sees your Strava password. A free Strava account works.</p>
        </>
      ) : (
        <div className="rounded-2xl border border-warning/30 bg-warning/10 p-3 text-sm" data-testid="strava-unavailable">
          <div className="font-semibold">Strava isn&apos;t available in Point & Eat yet</div>
          <p className="text-fg-muted">The Point & Eat owner still needs to finish setting up Point & Eat&apos;s Strava connection. You can set up Strava on your Apple Watch now (below) so it&apos;s ready.</p>
        </div>
      )}
    </Card>
  );
}

function Connected({ status, integ, waiting }: { status: HealthStatus; integ: HealthStatus["integrations"][number]; waiting: boolean }) {
  const qc = useQueryClient();
  const me = useMe();
  const router = useRouter();
  const [syncing, setSyncing] = useState(false);
  const [savingPrivacy, setSavingPrivacy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const today = todayIn(me.data!.profile.timezone);
  const current = settingsForDate(status.settings.map((s) => normalizeSettings(s)), today);
  const invalidate = () => ["health-status", "day", "me", "progress", "health-score", "activity-history"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));

  const sync = async () => {
    setSyncing(true);
    try {
      const r = await api<{ synced?: boolean; records?: number; skipped?: string }>("/api/strava/sync", { method: "POST", json: { days: 7 } });
      toast.success(r.skipped === "too_soon" ? "Already up to date" : `Strava synced${r.records ? ` · ${r.records} workout${r.records === 1 ? "" : "s"}` : ""}`);
      invalidate();
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setSyncing(false);
  };
  const setPrivacy = async (includePrivate: boolean) => {
    setSavingPrivacy(true);
    try {
      const r = await api<{ reauthorize?: string }>("/api/strava/settings", { method: "PATCH", json: { includePrivate, mobile: isIos() } });
      if (r.reauthorize) {
        await openWebsite(r.reauthorize); // Strava asks once for the extra permission
        void qc.invalidateQueries({ queryKey: ["health-status"] });
        return;
      }
      toast.success(includePrivate ? "Private activities will be imported" : "Private activities removed from Point & Eat");
      invalidate();
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setSavingPrivacy(false);
  };
  const makePrimary = async () => {
    try {
      const clean = { ...current, primary_source: "strava", mode: current.mode === "fixed" ? "manual" : current.mode } as Record<string, unknown>;
      for (const k of ["effective_from", "id", "user_id", "created_at"]) delete clean[k];
      await api("/api/activity/settings", { method: "PUT", json: clean });
      toast.success("Strava now counts for activity calories");
      invalidate();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
  const disconnect = async () => {
    setBusy(true);
    try {
      await api("/api/health/strava", { method: "DELETE", json: {} });
      toast.success("Strava disconnected and its data deleted from Point & Eat");
      invalidate();
      router.push("/profile/integrations");
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setBusy(false);
  };

  return (
    <>
      <Card className="space-y-4 p-5" data-testid="strava-connected">
        <div className="flex items-start gap-3">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-white" style={{ background: STRAVA_ORANGE }}>
            <Watch className="h-6 w-6" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-lg font-bold">Strava</span>
              {integ.status === "connected" ? <Tag tone="success">Connected</Tag> : <Tag tone="warning">Needs attention</Tag>}
            </div>
            <p className="text-sm text-fg-muted">
              {integ.strava?.athleteFirstName ? `${integ.strava.athleteFirstName}'s account · ` : ""}
              {waiting ? "Importing recent workouts…" : `Last sync ${ago(integ.last_success_at)}`}
            </p>
            {integ.status === "error" && integ.last_error && <p className="mt-1 text-xs text-warning">{integ.last_error}</p>}
          </div>
        </div>
        {!status.strava.available && <p className="rounded-xl bg-warning/10 p-2 text-xs text-warning">Strava syncing is paused because Point & Eat&apos;s Strava setup is incomplete.</p>}
        {integ.status === "error" && (
          <p className="text-sm">Strava access ended or expired. Disconnect, then connect again.</p>
        )}
        <Button className="w-full" onClick={sync} loading={syncing} disabled={!status.strava.available}>
          <RefreshCw className="h-4 w-4" /> Sync now
        </Button>
        {current.primary_source !== "strava" && (
          <div className="rounded-2xl border border-primary/25 bg-primary-soft/40 p-3 text-sm">
            <div className="font-semibold">Use Strava for activity calories?</div>
            <p className="text-xs text-fg-muted">
              Right now Point & Eat uses {current.primary_source === "manual" ? "workouts you log yourself" : current.primary_source === "garmin" ? "Garmin" : "Apple Health"} for calorie adjustments. Only one source counts, so nothing is added twice.
            </p>
            <Button size="sm" className="mt-2" onClick={makePrimary}>
              Use Strava
            </Button>
          </div>
        )}
      </Card>

      <Section title="Privacy">
        <Card className="space-y-4 p-4">
          <label className="flex items-center justify-between gap-3 text-sm">
            <span>
              <span className="flex items-center gap-1.5 font-medium">
                <Lock className="h-3.5 w-3.5" /> Include private activities
              </span>
              <span className="block text-xs text-fg-muted">“Only You” activities in Strava. Turning this off removes them from Point & Eat right away.</span>
            </span>
            <Switch checked={Boolean(integ.strava?.includePrivate)} onChange={setPrivacy} label="Include private activities" disabled={savingPrivacy} />
          </label>
          <a href="https://www.strava.com/settings/privacy" target="_blank" rel="noopener noreferrer" className="flex items-center justify-between rounded-2xl bg-muted px-4 py-3 text-sm font-semibold">
            Strava privacy controls <ExternalLink className="h-4 w-4 text-fg-subtle" />
          </a>
          <a href="https://www.strava.com/settings/apps" target="_blank" rel="noopener noreferrer" className="flex items-center justify-between rounded-2xl bg-muted px-4 py-3 text-sm font-semibold">
            Apps connected to your Strava account <ExternalLink className="h-4 w-4 text-fg-subtle" />
          </a>
          <Button variant="danger" className="w-full" onClick={() => setConfirm(true)}>
            Disconnect Strava
          </Button>
        </Card>
      </Section>

      <Sheet open={confirm} onOpenChange={setConfirm} title="Disconnect Strava?">
        <div className="space-y-4">
          <p className="text-sm text-fg-muted">Point & Eat will revoke its access to your Strava account and delete every workout it imported from Strava. Your Strava account and its activities are not affected. Workouts you logged in Point & Eat stay.</p>
          <Button variant="danger" className="w-full" onClick={disconnect} loading={busy}>
            Disconnect and delete Strava data
          </Button>
          <Button variant="secondary" className="w-full" onClick={() => setConfirm(false)}>
            Cancel
          </Button>
        </div>
      </Sheet>
    </>
  );
}

function AppleWatchGuide({ defaultOpen }: { defaultOpen: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const steps: React.ReactNode[] = [
    <>Install the free <b>Strava</b> app on your iPhone and sign in (or create a free account).</>,
    <>In Strava, tap <b>You</b>, then the <b>Settings</b> gear → <b>Manage Apps and Devices</b> → <b>Health</b> → <b>Connect</b>.</>,
    <>When iPhone asks, allow Strava to read <b>Workouts</b> (and <b>Workout Routes</b> if you want maps in Strava).</>,
    <>Back on Strava&apos;s Health screen, turn on <b>Automatic Uploads</b>.</>,
    <>Record workouts with the <b>Workout</b> app on your Apple Watch, as usual. Each one goes to Strava, then to Point & Eat.</>,
    <>Come back here and tap <b>Connect with Strava</b>.</>,
  ];
  return (
    <Section title="Apple Watch setup">
      <Card className="p-4">
        <button onClick={() => setOpen((o) => !o)} className="flex w-full items-center justify-between text-left" aria-expanded={open}>
          <span>
            <span className="block font-semibold">Send Apple Watch workouts to Strava</span>
            <span className="block text-xs text-fg-muted">One-time setup in the Strava app · about 2 minutes</span>
          </span>
          <ChevronDown className={cn("h-5 w-5 text-fg-subtle transition", open && "rotate-180")} />
        </button>
        {open && (
          <div className="mt-4 space-y-3">
            <ol className="space-y-3 text-[15px]">
              {steps.map((s, i) => (
                <li key={i} className="flex gap-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-white">{i + 1}</span>
                  <span>{s}</span>
                </li>
              ))}
            </ol>
            <p className="text-xs text-fg-subtle">
              Strava imports workouts recorded by Apple&apos;s Workout app (other apps may not sync), and only from the last 30 days. Using Garmin? Connect Garmin directly instead. If you connect both, Point & Eat counts each workout once.
            </p>
          </div>
        )}
      </Card>
    </Section>
  );
}

function DataUse({ retentionDays }: { retentionDays: number }) {
  return (
    <Section title="How Point & Eat uses Strava data">
      <Card className="space-y-2 p-4 text-sm">
        {[
          "Point & Eat reads your activities' type, start time, duration, distance, calories and device. Never titles, photos, routes or other athletes.",
          "Only you can see your Strava workouts in Point & Eat.",
          "Strava data, and anything calculated from it, is never shared with AI features or anyone else.",
          `Strava workouts are kept in Point & Eat for ${retentionDays} days, then deleted automatically.`,
          "Deleting a workout in Strava, or disconnecting, removes it from Point & Eat.",
        ].map((t) => (
          <p key={t} className="flex gap-2">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" /> <span>{t}</span>
          </p>
        ))}
        <p className="pt-1 text-xs text-fg-muted">
          More in Point & Eat&apos;s{" "}
          <Link href="/privacy" className="font-semibold text-primary underline">
            privacy policy
          </Link>
          .
        </p>
      </Card>
    </Section>
  );
}
