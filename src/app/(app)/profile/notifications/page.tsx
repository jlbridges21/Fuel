"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BellRing, Info } from "lucide-react";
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

export default function NotificationsPage() {
  const me = useMe();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["notif"], queryFn: () => api<{ prefs: Pref[]; subscribed: boolean }>("/api/notifications") });
  const [prefs, setPrefs] = useState<Pref[] | null>(null);
  const [support, setSupport] = useState<"ok" | "needs-install" | "unsupported" | "denied">("ok");
  const [busy, setBusy] = useState(false);
  const vapid = me.data?.integrations.vapidPublicKey;

  useEffect(() => {
    if (q.data && !prefs) setPrefs(q.data.prefs);
  }, [q.data, prefs]);

  useEffect(() => {
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) setSupport(ios && !isStandalone() ? "needs-install" : "unsupported");
    else if (Notification.permission === "denied") setSupport("denied");
  }, []);

  const enable = async () => {
    if (!vapid) return;
    setBusy(true);
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") {
        setSupport(perm === "denied" ? "denied" : "ok");
        throw new Error("Notifications weren't allowed.");
      }
      const reg = await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(vapid) }));
      await api("/api/push", { method: "POST", json: sub.toJSON() });
      qc.invalidateQueries({ queryKey: ["notif"] });
      toast.success("Reminders enabled on this device");
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setBusy(false);
  };

  const disable = async () => {
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      await api("/api/push", { method: "DELETE", json: { endpoint: sub?.endpoint } });
      await sub?.unsubscribe();
      qc.invalidateQueries({ queryKey: ["notif"] });
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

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
        {!me.data?.integrations.push ? (
          <Card className="flex gap-3 p-4 text-sm text-fg-muted">
            <Info className="h-5 w-5 shrink-0" /> Push notifications aren&apos;t configured on this server yet. The administrator can enable them (see README → Push notifications).
          </Card>
        ) : support === "needs-install" ? (
          <Card className="space-y-3 p-4">
            <p className="text-sm text-fg-muted">On iPhone, reminders work after Fuel is added to your Home Screen (iOS 16.4+).</p>
            <InstallSteps />
          </Card>
        ) : support === "unsupported" ? (
          <Card className="p-4 text-sm text-fg-muted">This browser doesn&apos;t support push notifications.</Card>
        ) : support === "denied" ? (
          <Card className="p-4 text-sm text-fg-muted">Notifications are blocked. Enable them in Settings → Notifications → Fuel, then return here.</Card>
        ) : (
          <Card className="flex items-center gap-3 p-4">
            <BellRing className="h-6 w-6 text-primary" />
            <div className="flex-1">
              <div className="font-semibold">{q.data?.subscribed ? "Reminders are on" : "Get gentle reminders"}</div>
              <div className="text-xs text-fg-muted">Notifications never show your nutrition numbers.</div>
            </div>
            {q.data?.subscribed ? (
              <Button size="sm" variant="secondary" onClick={disable}>
                Turn off
              </Button>
            ) : (
              <Button size="sm" onClick={enable} loading={busy}>
                Enable
              </Button>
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
                    <Switch checked={p.enabled} label={NOTIFICATION_DEFAULTS[p.kind].label} onChange={(v) => save(prefs.map((x, i) => (i === idx ? { ...x, enabled: v } : x)))} />
                  </div>
                  {p.enabled && (
                    <div className="flex items-center gap-2">
                      <Input type="time" className="h-9 w-32" value={p.time_local} onChange={(e) => e.target.value && save(prefs.map((x, i) => (i === idx ? { ...x, time_local: e.target.value } : x)))} aria-label="Time" />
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
