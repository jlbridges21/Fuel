"use client";
import { CheckCircle2, CircleAlert } from "lucide-react";
import { useOpsQuery } from "@/components/ops/context";
import { ErrorNote, OpsPageHeader, OwnerOnly, Panel } from "@/components/ops/ui";
import { Skeleton } from "@/components/ui/primitives";
import { fmtDate, fmtRelative } from "@/lib/ops/format";

interface RunState {
  last_run_at?: string;
  last_ok_at?: string;
  last_error?: string;
  last_error_at?: string;
  detail?: Record<string, unknown>;
}
interface Integration {
  key: string;
  name: string;
  configured: boolean;
  missing: string[];
  optionalMissing: string[];
  lastRun: RunState | null;
  note: string | null;
}

function Vars({ vars }: { vars: string[] }) {
  return (
    <>
      {vars.map((v, i) => (
        <span key={v}>
          {i > 0 && ", "}
          <code className="rounded bg-muted px-1 py-0.5 text-xs">{v}</code>
        </span>
      ))}
    </>
  );
}

const RUN_LABEL: Record<string, string> = {
  automations: "Automations engine (every 5 min)",
  admin_digests: "Digests & alerts (hourly)",
  resend_webhook: "Last Resend webhook",
  revenuecat_webhook: "Last RevenueCat webhook",
};

export default function IntegrationsPage() {
  const q = useOpsQuery<{ integrations: Integration[]; runs: Record<string, RunState | null>; userFactsRefreshedAt: string | null }>(["integrations"], "/api/ops/settings/integrations");
  return (
    <OwnerOnly what="integration settings">
      <OpsPageHeader title="Integrations" description="Keys live in Vercel → Settings → Environment Variables. Values are never shown here, only whether each is set." />
      {q.error && <ErrorNote error={q.error} onRetry={() => q.refetch()} />}
      {q.isLoading ? (
        <Skeleton className="h-64 w-full" />
      ) : q.data ? (
        <div className="space-y-6">
          <div className="grid gap-3 md:grid-cols-2">
            {q.data.integrations.map((i) => (
              <div key={i.key} className="rounded-2xl border border-line bg-card p-4 shadow-[var(--shadow)]">
                <div className="flex items-center gap-2">
                  {i.configured ? <CheckCircle2 className="h-5 w-5 text-success" aria-hidden /> : <CircleAlert className="h-5 w-5 text-warning" aria-hidden />}
                  <h2 className="font-semibold">{i.name}</h2>
                  <span className={`ml-auto rounded-full px-2 py-0.5 text-xs font-medium ${i.configured ? "bg-success/10 text-success" : "bg-warning/10 text-warning"}`}>{i.configured ? "Configured" : "Not configured"}</span>
                </div>
                {i.missing.length > 0 && (
                  <p className="mt-2 text-sm text-fg-muted">
                    Add <Vars vars={i.missing} />.
                  </p>
                )}
                {i.optionalMissing.length > 0 && (
                  <p className="mt-1 text-xs text-fg-subtle">
                    Optional: <Vars vars={i.optionalMissing} />
                  </p>
                )}
                {i.note && <p className="mt-2 break-all text-xs text-fg-muted">{i.note}</p>}
                {i.lastRun?.last_error && (
                  <p className="mt-2 text-xs text-danger">
                    Last error {fmtRelative(i.lastRun.last_error_at)}: {i.lastRun.last_error}
                  </p>
                )}
              </div>
            ))}
          </div>
          <Panel title="Recent activity">
            <dl className="grid gap-4 text-sm sm:grid-cols-2">
              {Object.entries(RUN_LABEL).map(([k, label]) => {
                const r = q.data!.runs[k];
                return (
                  <div key={k}>
                    <dt className="text-xs text-fg-muted">{label}</dt>
                    <dd className="mt-0.5 font-medium">{r?.last_run_at ? `${fmtRelative(r.last_run_at)} · ${fmtDate(r.last_run_at, true)}` : "Never"}</dd>
                    {r?.last_error && <dd className="text-xs text-danger">Error {fmtRelative(r.last_error_at)}: {r.last_error}</dd>}
                  </div>
                );
              })}
              <div>
                <dt className="text-xs text-fg-muted">User facts refreshed (segments)</dt>
                <dd className="mt-0.5 font-medium">{q.data.userFactsRefreshedAt ? fmtRelative(q.data.userFactsRefreshedAt) : "Never"}</dd>
              </div>
            </dl>
          </Panel>
        </div>
      ) : null}
    </OwnerOnly>
  );
}
