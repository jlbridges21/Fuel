"use client";
import { CheckCircle2 } from "lucide-react";
import { useState } from "react";
import { Button, Textarea } from "@/components/ui/primitives";
import { CANCEL_COMMENT_MAX, CANCEL_REASONS, type CancelReason } from "@/lib/ops/messaging/cancel-reasons";

export function CancelSurveyForm({ token }: { token: string }) {
  const [reason, setReason] = useState<CancelReason | null>(null);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!reason) {
      setError("Pick the answer that fits best.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/cancel-survey", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ t: token, reason, comment }),
        cache: "no-store",
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Couldn't send your answer.");
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't send your answer.");
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <p className="flex items-center gap-2 pt-2 text-success" role="status">
        <CheckCircle2 className="h-4 w-4" aria-hidden />
        Thank you. We read every answer.
      </p>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-4 pt-1">
      <fieldset className="space-y-2">
        <legend className="sr-only">Why did you cancel?</legend>
        {CANCEL_REASONS.map((r) => (
          <label key={r.value} className="flex cursor-pointer items-center gap-3 rounded-xl border border-line bg-bg px-3 py-2.5 text-sm text-fg has-[:checked]:border-primary has-[:checked]:bg-primary-soft">
            <input type="radio" name="reason" value={r.value} checked={reason === r.value} onChange={() => setReason(r.value)} className="accent-[var(--primary)]" />
            {r.label}
          </label>
        ))}
      </fieldset>
      <label className="block text-sm">
        <span className="font-medium text-fg">Anything else? (optional)</span>
        <Textarea className="mt-1" rows={3} value={comment} onChange={(e) => setComment(e.target.value)} maxLength={CANCEL_COMMENT_MAX} />
        <span className="mt-1 block text-right text-xs">
          {comment.length}/{CANCEL_COMMENT_MAX}
        </span>
      </label>
      {error && (
        <p className="text-danger" role="alert">
          {error}
        </p>
      )}
      <Button type="submit" loading={busy} className="w-full">
        Send answer
      </Button>
    </form>
  );
}
