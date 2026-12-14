"use client";
import { FlaskConical, Search, UserPlus } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/ops/ui";
import { Button, Input, Segmented, Spinner, cn } from "@/components/ui/primitives";
import { api, errorMessage } from "@/lib/client/api";
import type { DryRunResult } from "@/lib/ops/automations/walk";

interface UserHit {
  id: string;
  email: string;
  display_name: string | null;
  plan?: string | null;
}

const KIND_STYLE: Record<string, string> = {
  enter: "bg-primary",
  wait: "bg-warning",
  branch: "bg-[#8b5cf6]",
  send: "bg-success",
  skip: "bg-fg-subtle",
  defer: "bg-warning",
  exit: "bg-fg-muted",
  stop: "bg-danger",
};

export function DryRunPanel({
  flowId,
  canEnroll,
  hasPublished,
  hasUnsavedChanges,
  onResult,
  onSelectNode,
}: {
  flowId: string;
  canEnroll: boolean;
  hasPublished: boolean;
  hasUnsavedChanges: boolean;
  onResult: (r: DryRunResult | null) => void;
  onSelectNode: (id: string) => void;
}) {
  const [term, setTerm] = useState("");
  const [hits, setHits] = useState<UserHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [user, setUser] = useState<UserHit | null>(null);
  const [source, setSource] = useState<"draft" | "published">("draft");
  const [result, setResult] = useState<(DryRunResult & { user: { email: string | null; timezone: string } }) | null>(null);
  const [running, setRunning] = useState(false);
  const [enrollOpen, setEnrollOpen] = useState(false);
  const [enrolling, setEnrolling] = useState(false);

  useEffect(() => {
    const t = term.trim();
    if (t.length < 2) return;
    let cancelled = false;
    const h = setTimeout(async () => {
      setSearching(true);
      try {
        const r = await api<{ users: UserHit[] }>(`/api/ops/users/search?q=${encodeURIComponent(t)}`);
        if (!cancelled) setHits(r.users ?? []);
      } catch {
        if (!cancelled) setHits([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(h);
    };
  }, [term]);

  async function run(u: UserHit) {
    setRunning(true);
    try {
      const r = await api<DryRunResult & { user: { email: string | null; timezone: string } }>(`/api/ops/automations/${flowId}/dry-run`, { method: "POST", json: { user_id: u.id, source } });
      setResult(r);
      onResult(r);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setRunning(false);
    }
  }

  async function enroll() {
    if (!user) return;
    setEnrolling(true);
    try {
      const r = await api<{ enrolled: boolean; message: string }>(`/api/ops/automations/${flowId}/enroll`, { method: "POST", json: { user_id: user.id } });
      if (r.enrolled) toast.success(r.message);
      else toast.error(r.message);
      setEnrollOpen(false);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setEnrolling(false);
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-xs text-fg-muted">Walk this flow for one person using their current facts. Nothing is sent. The path lights up on the canvas.</p>
      <div>
        <label htmlFor="dry-run-user" className="mb-1.5 block text-[13px] font-medium text-fg-muted">
          User
        </label>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-subtle" aria-hidden />
          <Input
            id="dry-run-user"
            value={term}
            onChange={(e) => {
              setTerm(e.target.value);
              if (e.target.value.trim().length < 2) setHits([]);
            }}
            placeholder="Search by email or name"
            className="h-9 rounded-xl pl-9 text-sm"
            autoComplete="off"
          />
          {searching && <Spinner className="absolute right-3 top-2 h-4 w-4" />}
        </div>
        {hits.length > 0 && (
          <ul className="mt-1 max-h-48 overflow-auto rounded-xl border border-line bg-card text-sm" role="listbox" aria-label="Matching users">
            {hits.map((h) => (
              <li key={h.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={user?.id === h.id}
                  className={cn("w-full px-3 py-2 text-left hover:bg-muted", user?.id === h.id && "bg-primary-soft")}
                  onClick={() => {
                    setUser(h);
                    setHits([]);
                    setTerm(h.email);
                  }}
                >
                  <div className="truncate">{h.email}</div>
                  {(h.display_name || h.plan) && <div className="truncate text-xs text-fg-muted">{[h.display_name, h.plan].filter(Boolean).join(" · ")}</div>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div>
        <div className="mb-1.5 text-[13px] font-medium text-fg-muted">Version</div>
        <Segmented
          size="sm"
          value={source}
          onChange={setSource}
          options={[
            { value: "draft", label: "Saved draft" },
            { value: "published", label: "Published" },
          ]}
        />
        {source === "draft" && hasUnsavedChanges && <p className="mt-1 text-xs text-warning">Uses the last saved draft — save first to include your latest edits.</p>}
        {source === "published" && !hasPublished && <p className="mt-1 text-xs text-warning">Not published yet.</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={!user || (source === "published" && !hasPublished)} loading={running} onClick={() => user && run(user)}>
          <FlaskConical className="h-4 w-4" aria-hidden /> Run dry run
        </Button>
        {result && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setResult(null);
              onResult(null);
            }}
          >
            Clear
          </Button>
        )}
      </div>

      {result && (
        <div className="space-y-3">
          <div className={cn("rounded-xl px-3 py-2 text-xs", result.wouldEnroll ? "bg-success/10" : "bg-warning/10")}>
            <div className="font-semibold">{result.wouldEnroll ? `${result.user.email ?? "This user"} could enter this flow.` : `${result.user.email ?? "This user"} would not enter right now.`}</div>
            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-fg-muted">
              {result.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
              <li>Time zone: {result.user.timezone}</li>
            </ul>
          </div>
          <ol className="space-y-2">
            {result.steps.map((s, i) => (
              <li key={`${s.nodeId}-${i}`}>
                <button type="button" onClick={() => onSelectNode(s.nodeId)} className="flex w-full gap-2.5 rounded-xl border border-line p-2.5 text-left hover:bg-muted">
                  <span className={cn("mt-1 h-2.5 w-2.5 shrink-0 rounded-full", KIND_STYLE[s.kind] ?? "bg-fg-subtle")} aria-hidden />
                  <span className="min-w-0">
                    <span className="block text-xs font-semibold">
                      {i + 1}. {s.title}
                      <span className="font-normal text-fg-muted"> — {s.summary}</span>
                    </span>
                    <span className="block text-xs text-fg-muted">{s.decision}</span>
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </div>
      )}

      <div className="border-t border-line pt-4">
        <div className="text-sm font-medium">Enroll for real</div>
        <p className="mt-0.5 text-xs text-fg-muted">Puts the selected user into the live published version now (good for testing on yourself). Skips the re-entry rule and audience filter. Real emails and pushes follow.</p>
        <Button size="sm" variant="outline" className="mt-2" disabled={!user || !canEnroll} title={canEnroll ? undefined : "Activate the flow first"} onClick={() => setEnrollOpen(true)}>
          <UserPlus className="h-4 w-4" aria-hidden /> Enroll {user ? user.email : "user"}
        </Button>
        {!canEnroll && <p className="mt-1 text-xs text-fg-subtle">Available once the flow is published and active.</p>}
      </div>

      <ConfirmDialog
        open={enrollOpen}
        title="Enroll this user for real?"
        body={<>This user will start the live flow and receive its real emails and pushes. {user?.email}</>}
        confirmLabel="Enroll"
        loading={enrolling}
        onConfirm={enroll}
        onClose={() => setEnrollOpen(false)}
      />
    </div>
  );
}
