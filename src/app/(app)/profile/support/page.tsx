"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { formatDistanceToNow } from "date-fns";
import { Bug, CheckCircle2, HelpCircle, Inbox, Lightbulb, Mail, MessageSquare, RotateCcw } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Button, Card, cn, EmptyState, PageHeader, Segmented, Skeleton, Tag } from "@/components/ui/primitives";
import { api, errorMessage } from "@/lib/client/api";
import { useMe } from "@/lib/client/hooks";

interface Message {
  id: string;
  category: "question" | "bug" | "idea" | "other";
  body: string;
  page: string | null;
  user_agent: string | null;
  status: "unread" | "read" | "resolved";
  created_at: string;
  user: { email: string; name: string | null } | null;
}
const ICON = { question: HelpCircle, bug: Bug, idea: Lightbulb, other: MessageSquare };
const LABEL = { question: "Question", bug: "Bug", idea: "Idea", other: "Message" };

/** Shared admin inbox for in-app feedback and support questions. */
export default function SupportInboxPage() {
  const me = useMe();
  const qc = useQueryClient();
  const [filter, setFilter] = useState<"open" | "resolved">("open");
  const [open, setOpen] = useState<string | null>(null);
  const q = useQuery({ queryKey: ["admin-support"], queryFn: () => api<{ messages: Message[]; unread: number }>("/api/admin/support"), enabled: me.data?.profile.role === "super_admin" });

  const pendingRead = useRef<Promise<unknown> | null>(null);

  if (me.data && me.data.profile.role !== "super_admin") return <EmptyState title="Administrator access required" />;
  if (!q.data) return <Skeleton className="m-4 h-96" />;

  const setStatus = async (m: Message, status: Message["status"]) => {
    try {
      await api(`/api/admin/support/${m.id}`, { method: "PATCH", json: { status } });
      await qc.invalidateQueries({ queryKey: ["admin-support"] });
      qc.invalidateQueries({ queryKey: ["me"] });
      if (status === "resolved") toast.success("Marked resolved");
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
  // Opening marks it read; later actions wait for that so it can't land after them.
  const toggle = (m: Message) => {
    setOpen(open === m.id ? null : m.id);
    if (m.status === "unread") pendingRead.current = setStatus(m, "read");
  };
  const act = async (m: Message, status: Message["status"]) => {
    await pendingRead.current?.catch(() => undefined);
    await setStatus(m, status);
  };

  const list = q.data.messages.filter((m) => (filter === "open" ? m.status !== "resolved" : m.status === "resolved"));
  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="Support inbox" back="/profile" subtitle={q.data.unread ? `${q.data.unread} unread` : "All caught up"} />
      <div className="space-y-4 px-4 pb-10">
        <Segmented size="sm" value={filter} onChange={setFilter} options={[{ value: "open", label: "Open" }, { value: "resolved", label: "Resolved" }]} />
        {list.length === 0 ? (
          <EmptyState icon={<Inbox className="h-6 w-6" />} title={filter === "open" ? "No open messages" : "Nothing resolved yet"} body="Messages people send from Profile → Send feedback show up here." />
        ) : (
          <Card className="divide-y divide-line overflow-hidden" data-testid="support-inbox">
            {list.map((m) => {
              const Icon = ICON[m.category];
              const expanded = open === m.id;
              return (
                <div key={m.id} className={cn(m.status === "unread" && "bg-primary/5")}>
                  <button type="button" onClick={() => toggle(m)} className="flex w-full items-start gap-3 px-4 py-3 text-left" aria-expanded={expanded}>
                    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-muted text-fg-muted">
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className={cn("truncate text-sm", m.status === "unread" ? "font-bold" : "font-semibold")}>{m.user?.name ?? m.user?.email ?? "Unknown user"}</span>
                        {m.status === "unread" && <span className="h-2 w-2 shrink-0 rounded-full bg-primary" aria-label="Unread" />}
                        <span className="ml-auto shrink-0 text-xs text-fg-subtle">{formatDistanceToNow(new Date(m.created_at), { addSuffix: true })}</span>
                      </span>
                      <span className={cn("block text-sm text-fg-muted", !expanded && "line-clamp-2")}>
                        <Tag className="mr-1.5">{LABEL[m.category]}</Tag>
                        {m.body}
                      </span>
                    </span>
                  </button>
                  {expanded && (
                    <div className="space-y-3 px-4 pb-4 pl-[60px]">
                      <div className="text-xs text-fg-subtle">
                        {m.user?.email}
                        {m.page ? ` · from ${m.page}` : ""}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {m.user?.email && (
                          <a
                            href={`mailto:${m.user.email}?subject=${encodeURIComponent("Re: your Point & Eat " + LABEL[m.category].toLowerCase())}&body=${encodeURIComponent(`\n\n> ${m.body.slice(0, 500)}`)}`}
                            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-3.5 text-sm font-semibold text-white"
                          >
                            <Mail className="h-4 w-4" /> Reply by email
                          </a>
                        )}
                        {m.status !== "resolved" ? (
                          <Button size="sm" variant="secondary" onClick={() => act(m, "resolved")}>
                            <CheckCircle2 className="h-4 w-4" /> Resolve
                          </Button>
                        ) : (
                          <Button size="sm" variant="secondary" onClick={() => act(m, "read")}>
                            <RotateCcw className="h-4 w-4" /> Reopen
                          </Button>
                        )}
                        {m.status === "read" && (
                          <Button size="sm" variant="ghost" onClick={() => act(m, "unread")}>
                            Mark unread
                          </Button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </Card>
        )}
      </div>
    </div>
  );
}
