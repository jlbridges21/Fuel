"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Save, Trash2, Users } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useOps, useOpsQuery } from "@/components/ops/context";
import { PlanTag, SubStatusTag, useDebounced } from "@/components/ops/customers";
import { RuleBuilder } from "@/components/ops/rule-builder";
import { ConfirmDialog, CsvButton, DataTable, EmptyNote, ErrorNote, OpsPageHeader, Panel } from "@/components/ops/ui";
import { Button, Field, Input, Skeleton, Spinner, Textarea } from "@/components/ui/primitives";
import { api, errorMessage } from "@/lib/client/api";
import { EMPTY_GROUP, describeRule, type RuleGroup } from "@/lib/ops/conditions";
import { fmtDate, fmtNum, fmtRelative } from "@/lib/ops/format";
import { builderProblems } from "@/lib/ops/rule-builder-model";

interface Segment {
  id: string;
  name: string;
  description: string | null;
  rules: RuleGroup;
  seed_key: string | null;
  updated_at: string;
}

interface PreviewUser {
  user_id: string;
  email: string;
  display_name: string | null;
  plan: string;
  subscription_status: string | null;
  scans_used: number;
  created_at: string;
  last_active_at: string | null;
}

export default function SegmentEditorPage() {
  const { id } = useParams<{ id: string }>();
  const isNew = id === "new";
  const existing = useOpsQuery<{ segment: Segment; count: number | null; countError: string | null }>(["segment", id], isNew ? null : `/api/ops/segments/${id}`);
  if (!isNew && existing.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-64" />
      </div>
    );
  }
  if (!isNew && (existing.error || !existing.data)) {
    return (
      <>
        <BackLink />
        <ErrorNote error={existing.error ?? new Error("Segment not found.")} onRetry={() => existing.refetch()} />
      </>
    );
  }
  return <Editor key={id} id={isNew ? null : id} initial={existing.data?.segment ?? null} />;
}

function BackLink() {
  return (
    <Link href="/segments" className="mb-3 inline-flex items-center gap-1 text-sm text-fg-muted hover:text-fg">
      <ArrowLeft className="h-4 w-4" aria-hidden /> Segments
    </Link>
  );
}

function Editor({ id, initial }: { id: string | null; initial: Segment | null }) {
  const router = useRouter();
  const qc = useQueryClient();
  const { isOwner } = useOps();
  const [name, setName] = useState(initial?.name ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [rules, setRules] = useState<RuleGroup>(initial?.rules ?? EMPTY_GROUP);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const all = useOpsQuery<{ segments: Array<{ id: string; name: string }> }>(["segments"], "/api/ops/segments");
  const others = useMemo(() => (all.data?.segments ?? []).filter((s) => s.id !== id).map((s) => ({ id: s.id, name: s.name })), [all.data, id]);
  const names = Object.fromEntries(others.map((s) => [s.id, s.name]));

  const problems = builderProblems(rules, "segment");
  const debouncedRules = useDebounced(rules, 500);
  const debouncedKey = JSON.stringify(debouncedRules);
  const debouncedOk = builderProblems(debouncedRules, "segment").length === 0;
  const preview = useQuery({
    queryKey: ["ops", "segment-preview", debouncedKey],
    queryFn: () => api<{ count: number; users: PreviewUser[] }>("/api/ops/segments/preview", { method: "POST", json: { rules: debouncedRules } }),
    enabled: debouncedOk,
    staleTime: 30_000,
    placeholderData: (p) => p,
    retry: false,
  });

  const dirty = !initial || name !== initial.name || (description || "") !== (initial.description || "") || JSON.stringify(rules) !== JSON.stringify(initial.rules);
  useEffect(() => {
    if (!dirty || !isOwner) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, isOwner]);

  const save = async () => {
    if (!name.trim()) return toast.error("Give the segment a name.");
    if (problems.length) return toast.error(problems[0]);
    setSaving(true);
    try {
      const body = { name: name.trim(), description: description.trim() || null, rules };
      if (id) {
        await api(`/api/ops/segments/${id}`, { method: "PATCH", json: body });
        toast.success("Segment saved");
        await qc.invalidateQueries({ queryKey: ["ops", "segment", id] });
      } else {
        const r = await api<{ segment: { id: string } }>("/api/ops/segments", { method: "POST", json: body });
        toast.success("Segment created");
        await qc.invalidateQueries({ queryKey: ["ops", "segments"] });
        router.replace(`/segments/${r.segment.id}`);
        return;
      }
      await qc.invalidateQueries({ queryKey: ["ops", "segments"] });
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!id) return;
    setDeleting(true);
    try {
      await api(`/api/ops/segments/${id}`, { method: "DELETE" });
      toast.success("Segment deleted");
      await qc.invalidateQueries({ queryKey: ["ops", "segments"] });
      router.push("/segments");
    } catch (e) {
      toast.error(errorMessage(e));
      setDeleting(false);
      setConfirmDelete(false);
    }
  };

  return (
    <>
      <BackLink />
      <OpsPageHeader
        title={id ? initial?.name || "Segment" : "New segment"}
        description={id ? `Last changed ${fmtDate(initial?.updated_at)}. ${describeRule(rules, names)}` : "Build rules, check the live count and preview, then save."}
        actions={
          <>
            {id && (
              <Link href={`/users?segment=${id}`} className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-line bg-card px-3 text-sm font-semibold hover:bg-muted">
                <Users className="h-4 w-4" aria-hidden /> Open in Users
              </Link>
            )}
            {id && <CsvButton href={`/api/ops/segments/${id}`} label="Export members" />}
            {isOwner && id && (
              <Button size="sm" variant="outline" className="text-danger" onClick={() => setConfirmDelete(true)}>
                <Trash2 className="h-4 w-4" aria-hidden /> Delete
              </Button>
            )}
            {isOwner && (
              <Button size="sm" loading={saving} disabled={!dirty || !name.trim() || problems.length > 0} onClick={save}>
                <Save className="h-4 w-4" aria-hidden /> {id ? "Save" : "Create segment"}
              </Button>
            )}
          </>
        }
      />

      {!isOwner && <p className="mb-4 text-sm text-fg-muted">You can try rules and preview members; only owners can save changes.</p>}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="space-y-4">
          <Panel title="Details">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Name" htmlFor="seg-name">
                <Input id="seg-name" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} disabled={!isOwner} className="h-10 rounded-xl text-sm" />
              </Field>
              <Field label="Description" htmlFor="seg-desc" hint="Shown in pickers so others know what it means.">
                <Textarea id="seg-desc" rows={2} value={description} maxLength={500} onChange={(e) => setDescription(e.target.value)} disabled={!isOwner} className="rounded-xl text-sm" />
              </Field>
            </div>
          </Panel>
          <Panel title="Rules" description="Facts refresh about every 10 minutes; event conditions are always live.">
            <RuleBuilder value={rules} onChange={setRules} mode="segment" segments={others} />
          </Panel>
        </div>

        <Panel
          title={
            <span className="flex items-center gap-2">
              Matching users
              {preview.isFetching && <Spinner className="h-4 w-4" />}
            </span>
          }
          description={problems.length ? "Fix the rules to see a count." : preview.data ? `${fmtNum(preview.data.count)} ${preview.data.count === 1 ? "user" : "users"}${preview.data.count > 50 ? " · first 50 shown (newest sign-ups)" : ""}` : "Counting…"}
          bodyClassName="p-0"
        >
          <div aria-live="polite" className="sr-only">
            {preview.data ? `${preview.data.count} matching users` : ""}
          </div>
          {preview.error ? (
            <div className="p-4">
              <ErrorNote error={preview.error} onRetry={() => preview.refetch()} />
            </div>
          ) : !preview.data ? (
            <div className="space-y-2 p-4">
              {problems.length ? <EmptyNote title="Rules incomplete" body={problems[0]} /> : Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-10" />)}
            </div>
          ) : (
            <DataTable
              dense
              rows={preview.data.users}
              rowKey={(u) => u.user_id}
              onRowClick={(u) => router.push(`/users/${u.user_id}`)}
              empty="No users match these rules right now."
              columns={[
                {
                  key: "email",
                  header: "User",
                  render: (u) => (
                    <div className="min-w-0">
                      <div className="truncate font-medium">{u.email}</div>
                      {u.display_name && <div className="truncate text-xs text-fg-muted">{u.display_name}</div>}
                    </div>
                  ),
                },
                { key: "plan", header: "Plan", render: (u) => <PlanTag plan={u.plan} /> },
                { key: "subscription_status", header: "Sub", render: (u) => <SubStatusTag status={u.subscription_status} /> },
                { key: "scans_used", header: "Scans", align: "right", render: (u) => fmtNum(u.scans_used) },
                { key: "last_active_at", header: "Active", render: (u) => <span className="whitespace-nowrap text-fg-muted">{fmtRelative(u.last_active_at)}</span> },
              ]}
            />
          )}
        </Panel>
      </div>

      <ConfirmDialog
        open={confirmDelete}
        title={`Delete “${initial?.name}”?`}
        body="The segment is removed for everyone. Segments, automations or scheduled broadcasts that use it must be changed first."
        confirmLabel="Delete segment"
        danger
        loading={deleting}
        onConfirm={remove}
        onClose={() => setConfirmDelete(false)}
      />
    </>
  );
}
