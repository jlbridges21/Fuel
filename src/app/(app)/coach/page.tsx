"use client";
import { AiGate } from "@/components/ai-consent";
import { aiLimitMessage } from "@/lib/ai-limit-text";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUp, History, MessageSquarePlus, Sparkles, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import { toast } from "sonner";
import { Button, Card, cn, EmptyState, PageHeader } from "@/components/ui/primitives";
import { Sheet } from "@/components/ui/sheet";
import { api, ApiError, errorMessage } from "@/lib/client/api";
import { useMe } from "@/lib/client/hooks";

interface Msg {
  id?: string;
  role: "user" | "assistant";
  content: string;
  error?: boolean;
}

const SUGGESTIONS = [
  "What should I eat tonight to hit my protein goal?",
  "What can I eat with my remaining calories?",
  "How much protein have I averaged this week?",
  "Compare this week with last week",
  "What are some high-protein snacks?",
  "What are my most frequently logged meals?",
];

function CoachScreen() {
  const me = useMe();
  const qc = useQueryClient();
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);
  const convs = useQuery({ queryKey: ["coach-convs"], queryFn: () => api<{ conversations: Array<{ id: string; title: string; updated_at: string }> }>("/api/coach"), enabled: historyOpen });
  const available = me.data?.ai.features.coach !== false;

  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("q");
    if (q && available) {
      window.history.replaceState(null, "", "/coach");
      void send(q);
    }
  }, [available]); // eslint-disable-line react-hooks/exhaustive-deps

  const seen = useRef(0);
  useEffect(() => {
    // Only for something new, not when coming back to this tab.
    const now = messages.length + (sending ? 0.5 : 0);
    if (seen.current === now) return;
    seen.current = now;
    bottom.current?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "end" });
  }, [messages, sending]);

  const send = async (text: string) => {
    const t = text.trim();
    if (!t || sending) return;
    setInput("");
    setMessages((m) => [...m, { role: "user", content: t }]);
    setSending(true);
    try {
      const res = await api<{ conversation_id: string; reply: string }>("/api/coach", { method: "POST", json: { conversation_id: conversationId, message: t } });
      setConversationId(res.conversation_id);
      setMessages((m) => [...m, { role: "assistant", content: res.reply }]);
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
      <PageHeader
        title="Coach"
        subtitle="Answers based on your Point & Eat data"
        action={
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
              <h2 className="mt-3 text-lg font-bold">Ask your nutrition coach</h2>
              <p className="mt-1 max-w-xs text-sm text-fg-muted">I can see your logged meals, goals and trends. I can&apos;t change your data or give medical advice.</p>
            </div>
            {!available && <p className="mt-4 rounded-2xl bg-warning/10 p-3 text-center text-sm text-warning">{me.data?.ai.budgetBlocked && me.data.ai.budgetResetsAt ? aiLimitMessage(me.data.ai.budgetResetsAt) : "The coach isn't available right now."}</p>}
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
        className="above-tabs sticky bottom-[calc(env(safe-area-inset-bottom)+4.5rem)] z-10 bg-bg/90 px-4 pb-3 pt-2 backdrop-blur-xl"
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
            placeholder="Ask about your nutrition…"
            maxLength={2000}
            disabled={!available}
            className="max-h-32 flex-1 resize-none bg-transparent py-2 text-base outline-none placeholder:text-fg-subtle"
            aria-label="Message"
          />
          <Button type="submit" size="icon" disabled={!input.trim() || sending || !available} aria-label="Send">
            <ArrowUp className="h-5 w-5" />
          </Button>
        </div>
        <p className="mt-1 text-center text-[10px] text-fg-subtle">Coach replies are AI-generated estimates, not medical advice.</p>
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
                    qc.invalidateQueries({ queryKey: ["coach-convs"] });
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

export default function CoachPage() {
  return (
    <AiGate>
      <CoachScreen />
    </AiGate>
  );
}
