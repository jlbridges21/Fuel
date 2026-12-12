"use client";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button, Card, Skeleton, Tag } from "@/components/ui/primitives";
import { api, errorMessage } from "@/lib/client/api";

interface Status {
  pushConfigured: boolean;
  cronSecretSet: boolean;
  schedulerHealthy: boolean;
  lastRunAt: string | null;
  lastSuccessAt: string | null;
  lastResult: { sent?: number; failed?: number } | null;
  lastUnauthorizedAt: string | null;
  usersWithReminders: number;
  usersWithDevices: number;
  recent: Array<{ kind: string; date: string; status: string; detail: string | null; at: string; email: string | null }>;
  cronUrl: string;
}

const ago = (iso: string | null) => {
  if (!iso) return "never";
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
};

/** Administration → Reminders: shows whether scheduled reminders can actually go out. */
export function RemindersPanel() {
  const q = useQuery({ queryKey: ["admin-reminders"], queryFn: () => api<Status>("/api/admin/reminders"), refetchInterval: 60_000 });
  const [running, setRunning] = useState(false);
  if (q.isLoading) return <Skeleton className="h-64" />;
  if (!q.data) return <Card className="p-4 text-sm text-danger">{errorMessage(q.error)}</Card>;
  const s = q.data;
  const unauthorizedRecently = s.lastUnauthorizedAt && (!s.lastRunAt || s.lastUnauthorizedAt > s.lastRunAt);
  const problem = !s.pushConfigured
    ? "Push keys (VAPID) aren't set in Vercel, so no notifications can be sent."
    : !s.cronSecretSet
      ? "CRON_SECRET isn't set in Vercel. The scheduler can't be authorized without it."
      : unauthorizedRecently
        ? "The scheduler is calling the app, but with the wrong secret. Re-run supabase/scheduled-jobs.sql with the exact CRON_SECRET from Vercel."
        : !s.schedulerHealthy
          ? "Nothing has called the reminder job in the last 15 minutes, so scheduled reminders aren't being sent. Set up the Supabase scheduler (supabase/scheduled-jobs.sql)."
          : null;

  return (
    <div className="space-y-4">
      <Card className="space-y-3 p-4">
        <div className="flex items-center gap-2 font-bold">
          {problem ? <AlertTriangle className="h-5 w-5 text-warning" /> : <CheckCircle2 className="h-5 w-5 text-success" />}
          {problem ? "Reminders aren't going out" : "Reminders are running"}
        </div>
        {problem && <p className="text-sm text-fg-muted" data-testid="reminders-problem">{problem}</p>}
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm md:grid-cols-4">
          <dt className="text-fg-muted">Scheduler last ran</dt>
          <dd className="font-semibold">{ago(s.lastRunAt)}</dd>
          <dt className="text-fg-muted">Last result</dt>
          <dd className="font-semibold">{s.lastResult ? `${s.lastResult.sent ?? 0} sent, ${s.lastResult.failed ?? 0} failed` : "—"}</dd>
          <dt className="text-fg-muted">People with reminders on</dt>
          <dd className="font-semibold">{s.usersWithReminders}</dd>
          <dt className="text-fg-muted">People with a device set up</dt>
          <dd className="font-semibold">{s.usersWithDevices}</dd>
        </dl>
        <Button
          size="sm"
          variant="secondary"
          loading={running}
          onClick={async () => {
            setRunning(true);
            try {
              const r = await api<{ result: { sent: number; failed: number } }>("/api/admin/reminders", { method: "POST" });
              toast.success(r.result.sent || r.result.failed ? `Sent ${r.result.sent}, failed ${r.result.failed}` : "Nothing is due right now (reminders send within 15 minutes of their time).");
              q.refetch();
            } catch (e) {
              toast.error(errorMessage(e));
            }
            setRunning(false);
          }}
        >
          Send due reminders now
        </Button>
      </Card>

      <Card className="space-y-2 p-4 text-sm">
        <div className="font-bold">How scheduled reminders work</div>
        <p className="text-fg-muted">Every 5 minutes, Supabase&apos;s scheduler (pg_cron) calls the reminder job, which sends any reminder whose time has just passed. The job only runs when something calls it, so the scheduler must be set up once:</p>
        <ol className="list-decimal space-y-1 pl-5 text-fg-muted">
          <li>Open supabase/scheduled-jobs.sql from the project.</li>
          <li>
            Replace YOUR_APP_URL with the app&apos;s address, so the job URL is <code className="break-all font-mono text-xs">{s.cronUrl}</code>
          </li>
          <li>Replace YOUR_CRON_SECRET with the exact CRON_SECRET value from Vercel.</li>
          <li>Run it in the Supabase SQL Editor. This card turns green within 5 minutes.</li>
        </ol>
      </Card>

      <Card className="divide-y divide-line overflow-hidden">
        <div className="px-4 py-3 font-bold">Recent reminders</div>
        {s.recent.length === 0 && <p className="px-4 py-3 text-sm text-fg-muted">None sent yet.</p>}
        {s.recent.map((r, i) => (
          <div key={i} className="flex items-center gap-2 px-4 py-2.5 text-sm">
            <Tag tone={r.status === "sent" ? "success" : r.status === "failed" ? "warning" : "neutral"}>{r.status}</Tag>
            <span className="flex-1 truncate">
              {r.kind} · {r.email ?? "deleted user"}
              {r.detail ? ` · ${r.detail}` : ""}
            </span>
            <span className="whitespace-nowrap text-xs text-fg-subtle">{new Date(r.at).toLocaleString()}</span>
          </div>
        ))}
      </Card>
    </div>
  );
}
