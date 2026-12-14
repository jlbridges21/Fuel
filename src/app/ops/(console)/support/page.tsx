"use client";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useOpsQuery } from "@/components/ops/context";
import { Pager, PlanTag } from "@/components/ops/customers";
import { CATEGORY_LABEL, SupportStatusTag, SupportThread, type SupportReply, type SupportThreadData } from "@/components/ops/support-thread";
import { EmptyNote, ErrorNote, OpsPageHeader, Panel } from "@/components/ops/ui";
import { Segmented, Select, Skeleton, cn } from "@/components/ui/primitives";
import { api } from "@/lib/client/api";
import { fmtRelative } from "@/lib/ops/format";

type StatusFilter = "open" | "unread" | "resolved" | "all";

interface Row {
  id: string;
  user_id: string;
  category: string;
  body: string;
  status: "unread" | "read" | "resolved";
  created_at: string;
  reply_count: number;
  last_reply_at: string | null;
  user: { id: string; email: string; name: string | null; plan: string } | null;
}

interface ListResponse {
  messages: Row[];
  total: number;
  counts: Record<string, number>;
}

interface Detail {
  message: Omit<SupportThreadData, "replies"> & { user_id: string };
  user: { id: string; email: string; display_name: string | null; plan: string; created_at: string } | null;
  replies: SupportReply[];
  others: Array<{ id: string; category: string; status: string; created_at: string }>;
  emailConfigured: boolean;
}

const LIMIT = 50;

export default function SupportInboxPage() {
  const qc = useQueryClient();
  const [status, setStatus] = useState<StatusFilter>("open");
  const [category, setCategory] = useState("");
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<string | null>(null);
  const qs = new URLSearchParams({ status, page: String(page), limit: String(LIMIT), ...(category ? { category } : {}) }).toString();
  const list = useOpsQuery<ListResponse>(["support", "list", qs], `/api/ops/support?${qs}`, { placeholderData: (p) => p });
  const detail = useOpsQuery<Detail>(["support", "detail", openId], openId ? `/api/ops/support/${openId}` : null);

  // Opening an unread message marks it read (like the legacy inbox).
  useEffect(() => {
    if (detail.data?.message.status !== "unread" || !openId) return;
    api(`/api/ops/support/${openId}`, { method: "PATCH", json: { status: "read" } })
      .then(() => qc.invalidateQueries({ queryKey: ["ops", "support"] }))
      .catch(() => undefined);
  }, [detail.data?.message.status, openId, qc]);

  const counts = list.data?.counts ?? {};
  const openCount = (counts.unread ?? 0) + (counts.read ?? 0);

  return (
    <>
      <OpsPageHeader title="Support" description="Messages people send from Profile → Feedback in the app. Replies are emailed to them when email is configured, and every action is in the audit log." />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Segmented<StatusFilter>
          size="sm"
          className="w-auto"
          value={status}
          onChange={(v) => {
            setStatus(v);
            setPage(1);
          }}
          options={[
            { value: "open", label: <span className="px-2">Open{openCount ? ` (${openCount})` : ""}</span> },
            { value: "unread", label: <span className="px-2">Unread{counts.unread ? ` (${counts.unread})` : ""}</span> },
            { value: "resolved", label: <span className="px-2">Resolved</span> },
            { value: "all", label: <span className="px-2">All</span> },
          ]}
        />
        <Select
          aria-label="Category"
          value={category}
          onChange={(e) => {
            setCategory(e.target.value);
            setPage(1);
          }}
          className="h-9 w-auto rounded-xl py-0 text-sm"
        >
          <option value="">All categories</option>
          {Object.entries(CATEGORY_LABEL).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </Select>
      </div>
      {list.error && <ErrorNote error={list.error} onRetry={() => list.refetch()} />}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <Panel bodyClassName="p-0" title={list.data ? `${list.data.total} ${list.data.total === 1 ? "message" : "messages"}` : "Messages"}>
          {list.isLoading ? (
            <div className="space-y-2 p-4">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-14" />
              ))}
            </div>
          ) : !list.data?.messages.length ? (
            <div className="p-4">
              <EmptyNote title={status === "open" ? "Inbox zero" : "No messages"} body={status === "open" ? "No open support messages. New ones arrive from the app's feedback page." : "Nothing matches this filter."} />
            </div>
          ) : (
            <ul role="listbox" aria-label="Support messages" className="divide-y divide-line">
              {list.data.messages.map((m) => (
                <li key={m.id} role="option" aria-selected={openId === m.id}>
                  <button type="button" onClick={() => setOpenId(m.id)} className={cn("w-full px-4 py-3 text-left hover:bg-muted/60", openId === m.id && "bg-muted", m.status === "unread" && "font-semibold")}>
                    <div className="flex items-center gap-2 text-sm">
                      <span className="truncate">{m.user?.name ?? m.user?.email ?? "Deleted user"}</span>
                      <span className="ml-auto shrink-0 text-xs font-normal text-fg-muted">{fmtRelative(m.created_at)}</span>
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 text-xs font-normal text-fg-muted">
                      <span>{CATEGORY_LABEL[m.category] ?? m.category}</span>
                      <SupportStatusTag status={m.status} />
                      {m.reply_count > 0 && <span>{m.reply_count} repl{m.reply_count === 1 ? "y" : "ies"}</span>}
                    </div>
                    <p className="mt-1 line-clamp-2 text-xs font-normal text-fg-muted">{m.body}</p>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <div>
          {!openId ? (
            <EmptyNote title="Pick a message" body="Open a message to read it, reply, or mark it resolved." />
          ) : detail.isLoading ? (
            <Skeleton className="h-72" />
          ) : detail.error ? (
            <ErrorNote error={detail.error} onRetry={() => detail.refetch()} />
          ) : detail.data ? (
            <div className="space-y-3">
              {detail.data.user && (
                <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-card px-4 py-3 text-sm">
                  <Link href={`/users/${detail.data.user.id}`} className="font-medium hover:text-primary">
                    {detail.data.user.display_name ?? detail.data.user.email}
                  </Link>
                  <span className="text-fg-muted">{detail.data.user.email}</span>
                  <PlanTag plan={detail.data.user.plan} />
                  {detail.data.others.length > 0 && <span className="ml-auto text-xs text-fg-muted">{detail.data.others.length} other message{detail.data.others.length === 1 ? "" : "s"}</span>}
                </div>
              )}
              <SupportThread
                thread={{ ...detail.data.message, replies: detail.data.replies }}
                emailConfigured={detail.data.emailConfigured}
                invalidate={[["support"], ["user", detail.data.message.user_id]]}
              />
            </div>
          ) : null}
        </div>
      </div>
      {list.data && <Pager page={page} total={list.data.total} limit={LIMIT} onPage={setPage} />}
    </>
  );
}
