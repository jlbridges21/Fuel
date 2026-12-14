"use client";
import { CheckCircle2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/primitives";

export function UnsubscribeForm({ token, email, initialSubscribed }: { token: string; email: string; initialSubscribed: boolean }) {
  const [subscribed, setSubscribed] = useState(initialSubscribed);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [changed, setChanged] = useState(false);

  async function update(action: "unsubscribe" | "resubscribe") {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/unsubscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ t: token, action }),
        cache: "no-store",
      });
      const data = (await res.json().catch(() => ({}))) as { subscribed?: boolean; error?: string };
      if (!res.ok) throw new Error(data.error ?? "Couldn't save your preference.");
      setSubscribed(Boolean(data.subscribed));
      setChanged(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save your preference.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <p>
        Tips, offers and product news for <span className="font-medium text-fg">{email}</span>.
      </p>
      <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-bg p-3">
        <div>
          <div className="text-sm font-semibold text-fg">Marketing emails</div>
          <div className="text-xs" aria-live="polite">
            {subscribed ? "You're subscribed." : "You're unsubscribed."}
          </div>
        </div>
        {subscribed ? (
          <Button size="sm" variant="primary" loading={busy} onClick={() => update("unsubscribe")}>
            Unsubscribe
          </Button>
        ) : (
          <Button size="sm" variant="outline" loading={busy} onClick={() => update("resubscribe")}>
            Resubscribe
          </Button>
        )}
      </div>
      {changed && (
        <p className="flex items-center gap-2 text-success" role="status">
          <CheckCircle2 className="h-4 w-4" aria-hidden />
          {subscribed ? "Welcome back. You'll get our emails again." : "Done. You won't get marketing emails from us anymore."}
        </p>
      )}
      {error && (
        <p className="text-danger" role="alert">
          {error}
        </p>
      )}
      <p className="text-xs">We&apos;ll still send emails about your account and billing, like receipts and payment problems.</p>
    </div>
  );
}
