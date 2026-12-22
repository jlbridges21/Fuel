"use client";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { formatDistanceToNow } from "date-fns";
import { Bug, CheckCircle2, HelpCircle, Lightbulb, Send } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button, Card, cn, PageHeader, Section, Tag, Textarea } from "@/components/ui/primitives";
import { api, errorMessage, haptic } from "@/lib/client/api";

type Category = "question" | "bug" | "idea";
const CATEGORIES: Array<{ value: Category; label: string; icon: typeof Bug; placeholder: string }> = [
  { value: "question", label: "Question", icon: HelpCircle, placeholder: "What can we help with?" },
  { value: "bug", label: "Something's wrong", icon: Bug, placeholder: "What happened, and what did you expect? Which screen were you on?" },
  { value: "idea", label: "Idea", icon: Lightbulb, placeholder: "What would make Point & Eat better for you?" },
];
const STATUS: Record<string, { label: string; tone: "neutral" | "primary" | "success" }> = {
  unread: { label: "Sent", tone: "neutral" },
  read: { label: "Seen by the team", tone: "primary" },
  resolved: { label: "Resolved", tone: "success" },
};

export default function FeedbackPage() {
  const qc = useQueryClient();
  const [category, setCategory] = useState<Category>("question");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const mine = useQuery({ queryKey: ["my-support"], queryFn: () => api<{ messages: Array<{ id: string; category: string; body: string; status: string; created_at: string }> }>("/api/support") });
  const cat = CATEGORIES.find((c) => c.value === category)!;

  const send = async () => {
    setBusy(true);
    try {
      await api("/api/support", { method: "POST", json: { category, body: body.trim(), page: document.referrer ? new URL(document.referrer).pathname.slice(0, 200) : null } });
      haptic("success");
      setBody("");
      setSent(true);
      qc.invalidateQueries({ queryKey: ["my-support"] });
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setBusy(false);
  };

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="Send feedback" back="/profile" />
      <div className="space-y-5 px-4 pb-10">
        {sent ? (
          <Card className="space-y-3 p-5 text-center" data-testid="feedback-sent">
            <CheckCircle2 className="mx-auto h-10 w-10 text-success" />
            <div className="text-lg font-bold">Thanks — we got it</div>
            <p className="text-sm text-fg-muted">The Point & Eat team reads every message. If you asked a question, we&apos;ll reply by email.</p>
            <Button variant="secondary" onClick={() => setSent(false)}>
              Send another
            </Button>
          </Card>
        ) : (
          <Card className="space-y-4 p-4">
            <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Type of message">
              {CATEGORIES.map((c) => (
                <button
                  key={c.value}
                  type="button"
                  role="radio"
                  aria-checked={category === c.value}
                  onClick={() => setCategory(c.value)}
                  className={cn("flex flex-col items-center gap-1.5 rounded-2xl border px-2 py-3 text-[13px] font-semibold transition active:scale-[0.98]", category === c.value ? "border-primary bg-primary/5 text-primary ring-4 ring-primary/10" : "border-line bg-card text-fg-muted")}
                >
                  <c.icon className="h-5 w-5" />
                  {c.label}
                </button>
              ))}
            </div>
            <Textarea rows={6} value={body} onChange={(e) => setBody(e.target.value)} maxLength={4000} placeholder={cat.placeholder} aria-label="Message" />
            <Button size="lg" className="w-full" onClick={send} loading={busy} disabled={body.trim().length < 3}>
              <Send className="h-4 w-4" /> Send to the Point & Eat team
            </Button>
            <p className="text-center text-xs text-fg-subtle">
              We&apos;ll see your name and email so we can reply. You can also visit the{" "}
              <Link href="/support" className="underline">
                support page
              </Link>
              .
            </p>
          </Card>
        )}

        {(mine.data?.messages.length ?? 0) > 0 && (
          <Section title="Your messages">
            <Card className="divide-y divide-line overflow-hidden">
              {mine.data!.messages.map((m) => (
                <div key={m.id} className="space-y-1 px-4 py-3">
                  <div className="flex items-center justify-between gap-2 text-xs text-fg-muted">
                    <span>{formatDistanceToNow(new Date(m.created_at), { addSuffix: true })}</span>
                    <Tag tone={STATUS[m.status]?.tone ?? "neutral"}>{STATUS[m.status]?.label ?? m.status}</Tag>
                  </div>
                  <p className="line-clamp-3 text-sm">{m.body}</p>
                </div>
              ))}
            </Card>
          </Section>
        )}
      </div>
    </div>
  );
}
