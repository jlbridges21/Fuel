"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUp, Check, History, MessageSquarePlus, Sparkles, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import { toast } from "sonner";
import { RunHeader } from "@/components/run/header";
import { Button, Card, cn, EmptyState } from "@/components/ui/primitives";
import { Sheet } from "@/components/ui/sheet";
import { api, ApiError, errorMessage } from "@/lib/client/api";
import { useMe } from "@/lib/client/hooks";
import { useRefreshRun, useRunProfile } from "@/lib/client/run";

interface CoachAction {
  type: string;
  summary: string;
  requests: Array<{ method: "PATCH" | "PUT" | "POST"; path: string; body: Record<string, unknown> }>;
}

interface Msg {
  id?: string;
  role: "user" | "assistant";
  content: string;
  error?: boolean;
  action?: CoachAction | null;
  applied?: boolean;
}

const SUGGESTIONS = [
  "Why is today's workout an easy run?",
  "What pace should I run tomorrow?",
  "Why did my plan change this week?",
  "Can I move my long run to Sunday?",
  "Should I run today if I'm unusually tired?",
  "How should I fuel my next long run?",
  "What's a realistic finish time for my race?",
];

export default function RunCoachPage() {
  const me = useMe();
  const qc = useQueryClient();
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);
  const convs = useQuery({ queryKey: ["run", "coach-convs"], queryFn: () => api<{ conversations: Array<{ id: string; title: string; updated_at: string }> }>("/api/run/coach"), enabled: historyOpen });
  const prof = useRunProfile();
  const refresh = useRefreshRun();
  const aiOff = prof.data?.runner?.ai_coaching === false;
  const available = me.data?.ai.features.run_coach !== false && !aiOff;
  const [applying, setApplying] = useState<number | null>(null);
  const applyAction = async (idx: number, a: CoachAction) => {
    setApplying(idx);
    try {
      for (const r of a.requests) await api(r.path, { method: r.method, json: r.body });
      setMessages((m) => m.map((x, i) => (i === idx ? { ...x, applied: true } : x)));
      toast.success("Done — recorded in your plan history (you can undo it there).");
      refresh();
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setApplying(null);
  };

  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("q");
    if (q && available) {
      window.history.replaceState(null, "", "/run/coach");
      void send(q);
    }
  }, [available]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, sending]);

  const send = async (text: string) => {
    const t = text.trim();
    if (!t || sending) return;
    setInput("");
    setMessages((m) => [...m, { role: "user", content: t }]);
    setSending(true);
    try {
      const res = await api<{ conversation_id: string; reply: string; action: CoachAction | null }>("/api/run/coach", { method: "POST", json: { conversation_id: conversationId, message: t } });
      setConversationId(res.conversation_id);
      setMessages((m) => [...m, { role: "assistant", content: res.reply, action: res.action }]);
    } catch (e) {
      if (e instanceof ApiError && e.data?.conversation_id) setConversationId(String(e.data.conversation_id));
      setMessages((m) => [...m, { role: "assistant", content: errorMessage(e), error: true }]);
    }
    setSending(false);
  };

  const open = async (id: string) => {
    try {
      const res = await api<{ messages: Msg[] }>(`/api/coach/${id}`);
      setConversationId(id);
      setMessages(res.messages);
      setHistoryOpen(false);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <div className="mx-auto flex min-h-[calc(100dvh-6.5rem)] max-w-xl flex-col">
      <RunHeader
        subtitle="Running coach"
        right={
          <div className="flex gap-1">
            <button onClick={() => setHistoryOpen(true)} className="rounded-full p-2 hover:bg-muted" aria-label="Conversation history">
              <History className="h-5 w-5" />
            </button>
            <button
              onClick={() => {
                setConversationId(null);
                setMessages([]);
              }}
              className="rounded-full p-2 hover:bg-muted"
              aria-label="New conversation"
            >
              <MessageSquarePlus className="h-5 w-5" />
            </button>
          </div>
        }
      />

      <div className="flex-1 space-y-3 px-4 pb-4">
        {messages.length === 0 ? (
          <div className="pt-6">
            <div className="flex flex-col items-center text-center">
              <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary-soft text-primary dark:text-primary-bright">
                <Sparkles className="h-7 w-7" />
              </span>
              <h2 className="mt-3 text-lg font-bold">Ask your running coach</h2>
              <p className="mt-1 max-w-xs text-sm text-fg-muted">I can see your plan, workouts, feedback and plan changes. I can suggest changes for you to confirm, but I can&apos;t diagnose injuries or give medical advice.</p>
            </div>
            {!available && <p className="mt-4 rounded-2xl bg-warning/10 p-3 text-center text-sm text-warning">{aiOff ? "AI coaching is turned off in your Fuel Run settings." : "The coach is paused right now (AI not configured or monthly budget reached). Your plan and adjustments keep working."}</p>}
            <div className="mt-6 grid gap-2">
              {SUGGESTIONS.map((s) => (
                <button key={s} disabled={!available} onClick={() => send(s)} className="rounded-2xl border border-line bg-card px-4 py-3 text-left text-sm font-medium transition active:scale-[0.99] disabled:opacity-50">
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((m, i) => (
            <div key={m.id ?? i} className={cn("flex", m.role === "user" ? "justify-end" : "justify-start")}>
              <div
                className={cn(
                  "max-w-[85%] rounded-3xl px-4 py-2.5 text-[15px] leading-relaxed",
                  m.role === "user" ? "rounded-br-lg bg-primary text-white" : m.error ? "rounded-bl-lg bg-warning/10 text-warning" : "rounded-bl-lg border border-line bg-card",
                )}
              >
                {m.role === "assistant" && !m.error ? (
                  <div className="markdown">
                    <ReactMarkdown skipHtml disallowedElements={["img", "script", "iframe"]} unwrapDisallowed>
                      {m.content}
                    </ReactMarkdown>
                  </div>
                ) : (
                  <span className="whitespace-pre-wrap">{m.content}</span>
                )}
                {m.action && (
                  <div className="mt-2 rounded-2xl border border-primary/30 bg-primary-soft/40 p-3">
                    <div className="text-xs font-semibold uppercase tracking-wide text-primary">Suggested change</div>
                    <div className="mt-0.5 text-sm font-medium">{m.action.summary}</div>
                    {m.applied ? (
                      <div className="mt-2 flex items-center gap-1 text-sm font-semibold text-success">
                        <Check className="h-4 w-4" /> Applied
                      </div>
                    ) : (
                      <Button size="sm" className="mt-2" loading={applying === i} onClick={() => applyAction(i, m.action!)}>
                        Confirm change
                      </Button>
                    )}
                  </div>
                )}
              </div>
            </div>
          ))
        )}
        {sending && (
          <div className="flex justify-start">
            <div className="flex gap-1 rounded-3xl rounded-bl-lg border border-line bg-card px-4 py-3.5" aria-label="Coach is typing">
              {[0, 1, 2].map((i) => (
                <span key={i} className="h-2 w-2 animate-bounce rounded-full bg-fg-subtle" style={{ animationDelay: `${i * 120}ms` }} />
              ))}
            </div>
          </div>
        )}
        <div ref={bottom} />
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void send(input);
        }}
        className="sticky bottom-[calc(env(safe-area-inset-bottom)+4.5rem)] z-10 bg-bg/90 px-4 pb-3 pt-2 backdrop-blur-xl"
      >
        <div className="flex items-end gap-2 rounded-3xl border border-line bg-card p-1.5 pl-4 shadow-[var(--shadow)]">
          <textarea
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void send(input);
              }
            }}
            placeholder="Ask about your training…"
            maxLength={2000}
            disabled={!available}
            className="max-h-32 flex-1 resize-none bg-transparent py-2 text-base outline-none placeholder:text-fg-subtle"
            aria-label="Message"
          />
          <Button type="submit" size="icon" disabled={!input.trim() || sending || !available} aria-label="Send">
            <ArrowUp className="h-5 w-5" />
          </Button>
        </div>
        <p className="mt-1 text-center text-[10px] text-fg-subtle">AI-generated coaching, not medical advice. Changes always need your confirmation.</p>
      </form>

      <Sheet open={historyOpen} onOpenChange={setHistoryOpen} title="Conversations">
        {convs.data?.conversations.length === 0 ? (
          <EmptyState title="No conversations yet" />
        ) : (
          <div className="space-y-2">
            {convs.data?.conversations.map((c) => (
              <Card key={c.id} className="flex items-center gap-2 p-2 pl-4">
                <button className="min-w-0 flex-1 truncate py-2 text-left text-sm font-medium" onClick={() => open(c.id)}>
                  {c.title}
                </button>
                <button
                  aria-label="Delete conversation"
                  className="rounded-full p-2 text-fg-subtle hover:bg-muted"
                  onClick={async () => {
                    await api(`/api/coach/${c.id}`, { method: "DELETE" }).catch((e) => toast.error(errorMessage(e)));
                    if (conversationId === c.id) {
                      setConversationId(null);
                      setMessages([]);
                    }
                    qc.invalidateQueries({ queryKey: ["run", "coach-convs"] });
                  }}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </Card>
            ))}
          </div>
        )}
      </Sheet>
    </div>
  );
}
