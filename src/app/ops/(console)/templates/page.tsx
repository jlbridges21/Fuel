"use client";
import { useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { useOpsQuery } from "@/components/ops/context";
import { DataTable, ErrorNote, NotConfigured, OpsPageHeader, OwnerOnly, Panel, type Column } from "@/components/ops/ui";
import { Button, Skeleton, Switch, Tag } from "@/components/ui/primitives";
import { api, errorMessage } from "@/lib/client/api";
import { fmtDate } from "@/lib/ops/format";
import { newBlock } from "@/lib/ops/messaging/blocks";

interface TemplateListItem {
  id: string;
  name: string;
  category: "marketing" | "transactional";
  subject: string;
  archived: boolean;
  seed_key: string | null;
  updated_at: string;
  flows: Array<{ id: string; name: string; status: string }>;
}

interface StatsConfig {
  config: { email: boolean; postalAddress: boolean };
}

export default function TemplatesPage() {
  return (
    <OwnerOnly what="email templates">
      <TemplatesList />
    </OwnerOnly>
  );
}

function TemplatesList() {
  const router = useRouter();
  const qc = useQueryClient();
  const [archived, setArchived] = useState(false);
  const q = useOpsQuery<{ templates: TemplateListItem[] }>(["templates", archived], `/api/ops/templates${archived ? "?archived=1" : ""}`);
  const cfg = useOpsQuery<StatsConfig>(["messages-config"], "/api/ops/messages/stats?range=today");
  const [creating, setCreating] = useState(false);

  async function create() {
    setCreating(true);
    try {
      const res = await api<{ template: { id: string } }>("/api/ops/templates", {
        method: "POST",
        json: {
          name: "Untitled template",
          category: "marketing",
          subject: "A quick note from Point & Eat",
          preheader: "",
          blocks: [newBlock("heading"), newBlock("paragraph"), newBlock("button")],
        },
      });
      await qc.invalidateQueries({ queryKey: ["ops", "templates"] });
      toast.success("Template created");
      router.push(`/templates/${res.template.id}`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setCreating(false);
    }
  }

  const columns: Column<TemplateListItem>[] = [
    {
      key: "name",
      header: "Template",
      render: (t) => (
        <div className="min-w-0">
          <div className="font-medium">{t.name}</div>
          <div className="truncate text-xs text-fg-muted">{t.subject}</div>
        </div>
      ),
    },
    { key: "category", header: "Type", render: (t) => <Tag tone={t.category === "marketing" ? "primary" : "neutral"}>{t.category === "marketing" ? "Marketing" : "Transactional"}</Tag> },
    {
      key: "flows",
      header: "Used by",
      sortValue: (t) => t.flows.length,
      render: (t) => (t.flows.length ? <span className="text-xs">{t.flows.map((f) => f.name).join(", ")}</span> : <span className="text-xs text-fg-subtle">Not in a flow</span>),
    },
    { key: "status", header: "Status", sortValue: (t) => (t.archived ? 1 : 0), render: (t) => (t.archived ? <Tag>Archived</Tag> : t.seed_key ? <Tag tone="success">Starter</Tag> : <Tag tone="success">Active</Tag>) },
    { key: "updated_at", header: "Updated", render: (t) => fmtDate(t.updated_at) },
  ];

  return (
    <div>
      <OpsPageHeader
        title="Templates"
        description="Emails used by automations and broadcasts. Marketing emails get an unsubscribe link and your postal address automatically; transactional ones don't."
        actions={
          <Button size="sm" onClick={create} loading={creating}>
            <Plus className="h-4 w-4" aria-hidden />
            New template
          </Button>
        }
      />
      {cfg.data && !cfg.data.config.email && <NotConfigured what="sending email" env={["RESEND_API_KEY", "EMAIL_FROM"]}>You can still write and preview templates.</NotConfigured>}
      {cfg.data && !cfg.data.config.postalAddress && <NotConfigured what="marketing footer address" env="COMPANY_POSTAL_ADDRESS">Marketing emails won&apos;t send without it (it&apos;s required by law).</NotConfigured>}
      {q.isError && <ErrorNote error={q.error} onRetry={() => q.refetch()} />}
      <Panel
        title={archived ? "Archived templates" : "Templates"}
        actions={
          <label className="flex items-center gap-2 text-xs text-fg-muted">
            Show archived
            <Switch checked={archived} onChange={setArchived} label="Show archived templates" />
          </label>
        }
        bodyClassName="p-0"
      >
        {q.isLoading ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : (
          <DataTable
            rows={q.data?.templates ?? []}
            columns={columns}
            rowKey={(t) => t.id}
            onRowClick={(t) => router.push(`/templates/${t.id}`)}
            empty="No templates yet. Create one to use it in a flow or broadcast."
            initialSort={{ key: "updated_at", dir: "desc" }}
          />
        )}
      </Panel>
    </div>
  );
}
