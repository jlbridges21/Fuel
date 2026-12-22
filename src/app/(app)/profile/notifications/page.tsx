"use client";
import { NATIVE } from "@/lib/native/flag";
import { useNativePush } from "@/lib/native/push";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BellRing, Info, Send } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { InstallSteps } from "@/components/home/install-card";
import { Button, Card, cn, Input, PageHeader, Section, Switch } from "@/components/ui/primitives";
import { api, errorMessage } from "@/lib/client/api";
import { isStandalone, useMe } from "@/lib/client/hooks";
import { NOTIFICATION_DEFAULTS, type NotificationKind } from "@/lib/notifications";

interface Pref {
  kind: NotificationKind;
  enabled: boolean;
  time_local: string;
  days: number[];
}

function urlBase64ToUint8Array(base64: string) {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const b = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(b);
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

const DAY = ["S", "M", "T", "W", "T", "F", "S"];

/** navigator.serviceWorker.ready never settles if no worker is registered; don't hang the UI on it. */
async function swReady(ms = 4000): Promise<ServiceWorkerRegistration> {
  const reg = await Promise.race([navigator.serviceWorker.ready, new Promise<null>((r) => setTimeout(() => r(null), ms))]);
  if (!reg) throw new Error("Point & Eat's background service isn't running. Close and reopen the app, then try again.");
  return reg;
}

interface TestResult {
  device: string;
  ok: boolean;
  reason?: string;
  thisDevice: boolean;
}

/** How this device receives reminders. The website and the iPhone app each provide one. */
interface DevicePush {
  configured: boolean;
  support: "ok" | "needs-install" | "unsupported" | "denied";
  /** undefined while checking, null when reminders are off here. */
  endpoint: string | null | undefined;
  enable: () => Promise<void>;
  disable: () => Promise<void>;
}

function useAppPush(): DevicePush {
  const me = useMe();
  const p = useNativePush();
  return { configured: me.data?.integrations.nativePush ?? true, support: p.state === "denied" ? "denied" : "ok", endpoint: p.state === "loading" ? undefined : p.endpoint, enable: p.enable, disable: p.disable };
}

function useWebPush(): DevicePush {
  const me = useMe();
  const qc = useQueryClient();
  const [support, setSupport] = useState<DevicePush["support"]>("ok");
  const [endpoint, setEndpoint] = useState<string | null | undefined>(undefined);
  const vapid = me.data?.integrations.vapidPublicKey;

  useEffect(() => {
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) setSupport(ios && !isStandalone() ? "needs-install" : "unsupported");
    else if (Notification.permission === "denied") setSupport("denied");
  }, []);

  // Check this device's own subscription and re-send it to the server. iOS can
  // silently rotate push endpoints; re-syncing keeps reminders reaching the phone.
  useEffect(() => {
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) return setEndpoint(null);
    let cancelled = false;
    (async () => {
      try {
        const reg = await swReady();
        const sub = await reg.pushManager.getSubscription();
        if (sub && Notification.permission === "granted") {
          await api("/api/push", { method: "POST", json: sub.toJSON() });
          qc.invalidateQueries({ queryKey: ["notif"] });
        }
        if (!cancelled) setEndpoint(sub?.endpoint ?? null);
      } catch {
        if (!cancelled) setEndpoint(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [qc]);

  const enable = async () => {
    if (!vapid) return;
    const perm = await Notification.requestPermission();
    if (perm !== "granted") {
      setSupport(perm === "denied" ? "denied" : "ok");
      throw new Error("Notifications weren't allowed.");
    }
    const reg = await swReady();
    const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(vapid) }));
    await api("/api/push", { method: "POST", json: sub.toJSON() });
    setEndpoint(sub.endpoint);
  };

  const disable = async () => {
    const reg = await swReady();
    const sub = await reg.pushManager.getSubscription();
    if (!sub) return;
    await api("/api/push", { method: "DELETE", json: { endpoint: sub.endpoint } });
    await sub.unsubscribe();
    setEndpoint(null);
  };

  return { configured: me.data?.integrations.push ?? true, support, endpoint, enable, disable };
}

const useDevicePush = NATIVE ? useAppPush : useWebPush;

export default function NotificationsPage() {
  const me = useMe();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["notif"], queryFn: () => api<{ prefs: Pref[]; subscribed: boolean }>("/api/notifications") });
  const [prefs, setPrefs] = useState<Pref[] | null>(null);
  const device = useDevicePush();
  const { support, endpoint: deviceEndpoint } = device;
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResults, setTestResults] = useState<TestResult[] | null>(null);

  useEffect(() => {
    if (q.data && !prefs) setPrefs(q.data.prefs);
  }, [q.data, prefs]);

  const turn = (on: boolean) => async () => {
    setBusy(true);
    try {
      await (on ? device.enable() : device.disable());
      setTestResults(null);
      qc.invalidateQueries({ queryKey: ["notif"] });
      if (on) toast.success(`Reminders enabled on this ${NATIVE ? "iPhone" : "device"}`);
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setBusy(false);
  };

  const sendTest = async () => {
    setTesting(true);
    setTestResults(null);
    try {
      const r = await api<{ results: TestResult[] }>("/api/push/test", { method: "POST", json: { endpoint: deviceEndpoint ?? undefined } });
      setTestResults(r.results);
      const okCount = r.results.filter((x) => x.ok).length;
      if (okCount === r.results.length) toast.success(okCount === 1 ? "Test sent. It should appear in a few seconds." : `Test sent to ${okCount} devices.`);
      else if (okCount) toast.warning(`Sent to ${okCount} of ${r.results.length} devices.`);
      else toast.error("The test couldn't be delivered.");
      qc.invalidateQueries({ queryKey: ["notif"] });
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setTesting(false);
  };

  // On this device, trust the browser's own subscription once we've checked it.
  const onHere = deviceEndpoint === undefined ? Boolean(q.data?.subscribed) : Boolean(deviceEndpoint);
  const elsewhereOnly = deviceEndpoint === null && Boolean(q.data?.subscribed);

  const save = async (next: Pref[]) => {
    setPrefs(next);
    try {
      await api("/api/notifications", { method: "PUT", json: { prefs: next } });
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="Reminders" back="/profile" />
      <div className="space-y-5 px-4">
        {me.data && !device.configured ? (
          <Card className="flex gap-3 p-4 text-sm text-fg-muted">
            <Info className="h-5 w-5 shrink-0" /> Reminders aren&apos;t available yet. Please check back soon.
          </Card>
        ) : support === "needs-install" ? (
          <Card className="space-y-3 p-4">
            <p className="text-sm text-fg-muted">On iPhone, reminders work after Point & Eat is added to your Home Screen (iOS 16.4+).</p>
            <InstallSteps />
          </Card>
        ) : support === "unsupported" ? (
          <Card className="p-4 text-sm text-fg-muted">This browser doesn&apos;t support push notifications.</Card>
        ) : support === "denied" ? (
          <Card className="p-4 text-sm text-fg-muted">Notifications are off for Point &amp; Eat. Turn them on in Settings → Notifications → Point &amp; Eat, then come back here.</Card>
        ) : (
          <Card className="p-4">
            <div className="flex items-center gap-3">
              <BellRing className="h-6 w-6 shrink-0 text-primary" />
              <div className="min-w-0 flex-1">
                <div className="font-semibold">{onHere ? "Reminders are on" : elsewhereOnly ? "Reminders are on for another device" : "Get gentle reminders"}</div>
                <div className="text-xs text-fg-muted">Notifications never show your nutrition numbers.</div>
              </div>
              {onHere ? (
                <Button size="sm" variant="secondary" onClick={turn(false)} loading={busy}>
                  Turn off
                </Button>
              ) : (
                <Button size="sm" onClick={turn(true)} loading={busy}>
                  {elsewhereOnly ? "Enable here" : "Enable"}
                </Button>
              )}
            </div>
            {q.data?.subscribed && (
              <div className="mt-3 border-t border-line pt-3">
                <Button size="sm" variant="secondary" className="w-full" onClick={sendTest} loading={testing} data-testid="test-push">
                  <Send className="h-4 w-4" /> Send test notification
                </Button>
                {testResults && (
                  <ul className="mt-2 space-y-1 text-xs" data-testid="test-push-results">
                    {testResults.map((r, i) => (
                      <li key={i} className={r.ok ? "text-success" : "text-danger"}>
                        {r.ok ? "✓" : "✕"} {r.device}
                        {r.thisDevice ? " (this device)" : ""} — {r.ok ? "sent. If nothing appears, check Settings → Notifications → Point & Eat and Focus mode." : r.reason}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </Card>
        )}

        {prefs && (
          <Section title="Schedule">
            <Card className="divide-y divide-line overflow-hidden">
              {prefs.map((p, idx) => (
                <div key={p.kind} className="space-y-2 px-4 py-3">
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-medium">{NOTIFICATION_DEFAULTS[p.kind].label}</span>
                    <Switch checked={p.enabled} label={NOTIFICATION_DEFAULTS[p.kind].label} onChange={(v) => {
                        void save(prefs.map((x, i) => (i === idx ? { ...x, enabled: v } : x)));
                        // In the app, ask iOS now; otherwise the reminder would be on but never arrive.
                        if (NATIVE && v && device.configured && support === "ok" && deviceEndpoint === null && !busy) void turn(true)();
                      }} />
                  </div>
                  {p.enabled && (
                    <div className="flex flex-wrap items-center gap-2">
                      <Input type="time" className="h-9 w-36" value={p.time_local} onChange={(e) => e.target.value && save(prefs.map((x, i) => (i === idx ? { ...x, time_local: e.target.value } : x)))} aria-label="Time" />
                      <div className="flex gap-1">
                        {DAY.map((d, di) => (
                          <button
                            key={di}
                            onClick={() => {
                              const days = p.days.includes(di) ? p.days.filter((x) => x !== di) : [...p.days, di].sort();
                              if (days.length) void save(prefs.map((x, i) => (i === idx ? { ...x, days } : x)));
                            }}
                            className={cn("h-8 w-8 rounded-full text-xs font-semibold", p.days.includes(di) ? "bg-primary text-white" : "bg-muted text-fg-muted")}
                            aria-pressed={p.days.includes(di)}
                            aria-label={`Day ${di}`}
                          >
                            {d}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </Card>
            <p className="px-1 text-xs text-fg-subtle">Times use your time zone ({me.data?.profile.timezone}). Delivery can be a few minutes late.</p>
          </Section>
        )}
      </div>
    </div>
  );
}
