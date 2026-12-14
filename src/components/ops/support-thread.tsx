"use client";
import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Mail, RotateCcw, StickyNote } from "lucide-react";
import { useId, useState } from "react";
import { toast } from "sonner";
import { Button, Tag, Textarea, cn } from "@/components/ui/primitives";
import { api, errorMessage } from "@/lib/client/api";
import { fmtDate } from "@/lib/ops/format";
import { ConfirmDialog } from "./ui";

export interface SupportReply {
  id: string;
  author_email: string | null;
  body: string;
  delivery: "email" | "note";
  email_status: string | null;
  created_at: string;
}

export interface SupportThreadData {
  id: string;
  category: string;
  body: string;
  page: string | null;
  status: "unread" | "read" | "resolved";
  created_at: string;
  resolved_at: string | null;
  replies: SupportReply[];
}

export const CATEGORY_LABEL: Record<string, string> = { question: "Question", bug: "Bug report", idea: "Idea", other: "Other" };

export function SupportStatusTag({ status }: { status: string }) {
  if (status === "unread") return <Tag tone="primary">Unread</Tag>;
  if (status === "resolved") return <Tag tone="success">Resolved</Tag>;
  return <Tag>Open</Tag>;
}

const EMAIL_STATUS: Record<string, string> = {
  sent: "Emailed",
  failed: "Email failed — saved as a note",
  not_configured: "Email not configured — saved as a note",
  suppressed: "Address suppressed (bounce/spam) — saved as a note",
  no_email: "No email address — saved as a note",
};

/** A support message with its replies, an inline reply box and status buttons. Invalidates ["ops", ...invalidate] after changes. */
export function SupportThread({ thread, emailConfigured, invalidate }: { thread: SupportThreadData; emailConfigured: boolean; invalidate: unknown[][] }) {
  const qc = useQueryClient();
  const id = useId();
  const [reply, setReply] = useState("");
  const [resolve, setResolve] = useState(true);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [mailto, setMailto] = useState<string | null>(null);

  const refresh = () => Promise.all(invalidate.map((k) => qc.invalidateQueries({ queryKey: ["ops", ...k] })));

  const send = async (asEmail: boolean) => {
    setBusy(true);
    try {
      const r = await api<{ emailStatus: string | null; mailto: string | null }>(`/api/ops/support/${thread.id}/reply`, { method: "POST", json: { body: reply.trim(), send_email: asEmail, resolve } });
      if (!asEmail) toast.success("Note saved");
      else if (r.emailStatus === "sent") toast.success("Reply emailed");
      else {
        toast.warning(EMAIL_STATUS[r.emailStatus ?? ""] ?? "Saved as a note");
        setMailto(r.mailto);
      }
      setReply("");
      setConfirm(false);
      await refresh();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const setStatus = async (status: "unread" | "read" | "resolved") => {
    try {
      await api(`/api/ops/support/${thread.id}`, { method: "PATCH", json: { status } });
      toast.success(status === "resolved" ? "Marked resolved" : status === "unread" ? "Marked unread" : "Reopened");
      await refresh();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <article className={cn("rounded-2xl border border-line bg-card p-4", thread.status === "unread" && "border-primary/40")}>
      <header className="flex flex-wrap items-center gap-2 text-xs text-fg-muted">
        <Tag>{CATEGORY_LABEL[thread.category] ?? thread.category}</Tag>
        <SupportStatusTag status={thread.status} />
        <time dateTime={thread.created_at}>{fmtDate(thread.created_at, true)}</time>
        {thread.page && <span className="truncate">from {thread.page}</span>}
        <div className="ml-auto flex gap-1">
          {thread.status !== "resolved" ? (
            <Button size="sm" variant="ghost" className="h-8" onClick={() => setStatus("resolved")}>
              <CheckCircle2 className="h-4 w-4" aria-hidden /> Resolve
            </Button>
          ) : (
            <Button size="sm" variant="ghost" className="h-8" onClick={() => setStatus("read")}>
              <RotateCcw className="h-4 w-4" aria-hidden /> Reopen
            </Button>
          )}
          {thread.status === "read" && (
            <Button size="sm" variant="ghost" className="h-8" onClick={() => setStatus("unread")}>
              Mark unread
            </Button>
          )}
        </div>
      </header>
      <p className="mt-3 whitespace-pre-wrap text-sm">{thread.body}</p>

      {thread.replies.length > 0 && (
        <ol className="mt-4 space-y-2 border-l-2 border-line pl-3">
          {thread.replies.map((r) => (
            <li key={r.id} className="text-sm">
              <div className="flex flex-wrap items-center gap-2 text-xs text-fg-muted">
                {r.delivery === "email" ? <Mail className="h-3.5 w-3.5" aria-label="Emailed" /> : <StickyNote className="h-3.5 w-3.5" aria-label="Internal note" />}
                <span>{r.author_email ?? "Team"}</span>
                <time dateTime={r.created_at}>{fmtDate(r.created_at, true)}</time>
                {r.email_status && r.email_status !== "sent" && <span className="text-warning">{EMAIL_STATUS[r.email_status] ?? r.email_status}</span>}
                {r.delivery === "note" && !r.email_status && <span>internal note</span>}
              </div>
              <p className="mt-0.5 whitespace-pre-wrap">{r.body}</p>
            </li>
          ))}
        </ol>
      )}

      <div className="mt-4">
        <label htmlFor={`${id}-reply`} className="text-xs font-medium text-fg-muted">
          Reply
        </label>
        <Textarea id={`${id}-reply`} rows={3} maxLength={5000} value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Write a reply…" className="mt-1 rounded-xl text-sm" />
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs text-fg-muted">
            <input type="checkbox" checked={resolve} onChange={(e) => setResolve(e.target.checked)} /> Mark resolved
          </label>
          <div className="ml-auto flex gap-2">
            <Button size="sm" variant="ghost" disabled={!reply.trim()} loading={busy && !confirm} onClick={() => send(false)}>
              Save as note
            </Button>
            <Button size="sm" disabled={!reply.trim()} onClick={() => setConfirm(true)}>
              <Mail className="h-4 w-4" aria-hidden /> {emailConfigured ? "Send reply" : "Save reply"}
            </Button>
          </div>
        </div>
        {!emailConfigured && <p className="mt-1 text-xs text-fg-subtle">Email isn&apos;t configured (RESEND_API_KEY, EMAIL_FROM), so replies are saved and you can send them from your own mail app.</p>}
        {mailto && (
          <a href={mailto} className="mt-2 inline-flex items-center gap-1 text-xs text-primary hover:underline">
            <Mail className="h-3.5 w-3.5" aria-hidden /> Open the reply in your mail app
          </a>
        )}
      </div>

      <ConfirmDialog
        open={confirm}
        title={emailConfigured ? "Email this reply?" : "Save this reply?"}
        body={emailConfigured ? "The user gets your reply by email from Point & Eat. This can't be unsent." : "Email isn't configured, so the reply is saved and you'll get a link to send it from your mail app."}
        confirmLabel={emailConfigured ? "Send reply" : "Save reply"}
        loading={busy}
        onConfirm={() => send(true)}
        onClose={() => setConfirm(false)}
      />
    </article>
  );
}
