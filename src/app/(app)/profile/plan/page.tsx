"use client";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { usePlans, useRestore } from "@/components/billing/paywall";
import { Button, Card, PageHeader, Section, Skeleton } from "@/components/ui/primitives";
import { useMe } from "@/lib/client/hooks";
import { openPaywall } from "@/lib/client/paywall";
import { NATIVE } from "@/lib/native/flag";
import { native } from "@/lib/native/native";
import { confirmPlan, isPaid } from "@/lib/native/purchases";
import { planSummary } from "@/lib/plan-text";

export default function PlanPage() {
  const me = useMe();
  const qc = useQueryClient();
  const { restore, busy } = useRestore();
  const [opening, setOpening] = useState(false);
  const plan = me.data?.plan;
  const paid = isPaid(plan);
  const sub = plan?.subscription ?? null;
  const offers = usePlans(me.data?.profile.id, paid);
  if (!me.data || !plan) return <Skeleton className="m-4 h-64" />;

  const text = planSummary(plan, me.data.profile.timezone);
  const next = offers.data?.next ? (/annual/.test(offers.data.next) ? "Annual" : "Monthly") : null;
  const used = me.data.ai.budgetUsed;
  const resets = me.data.ai.budgetResetsAt;
  // Apple still has something to manage: active, ending, or a payment that failed.
  const manageable = NATIVE && sub?.store === "app_store" && sub.status !== "expired" && sub.status !== "refunded";

  const manage = async () => {
    // Only against double taps: Apple's sheet covers the screen while it's open.
    setOpening(true);
    setTimeout(() => setOpening(false), 2500);
    try {
      await (await native()).Purchases.manage();
      await confirmPlan(qc, me.data!.profile.id).catch(() => undefined);
      void offers.refetch();
    } catch {
      toast.error("Couldn't open your subscriptions. Go to Settings → your name → Subscriptions.");
    }
  };

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="Plan" back="/profile" />
      <div className="space-y-5 px-4 pb-8">
        <Card className="space-y-1 p-4" data-testid="current-plan">
          <div className="text-[13px] text-fg-muted">Current plan</div>
          <div className="font-display text-2xl font-bold">{text.title}</div>
          {text.lines.map((l) => (
            <p key={l} className="text-[15px] text-fg-muted">
              {l}
            </p>
          ))}
          {next && <p className="text-[15px] text-fg-muted">Changes to {next} when this period ends.</p>}
        </Card>

        {typeof used === "number" && plan.plan !== "trial" && (
          <Section title="AI use this month">
            <Card className="space-y-2 p-4">
              <div className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
                <div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(used * 100, 1)}%` }} />
              </div>
              <p className="text-sm text-fg-muted">
                {used < 0.01 ? "Less than 1%" : `${Math.round(used * 100)}%`} of your monthly limit used{resets ? `. Resets ${new Date(resets).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" })}` : ""}.
              </p>
            </Card>
          </Section>
        )}

        {NATIVE && plan.plan !== "comp" && (
          <div className="space-y-2">
            {!paid && (
              <Button size="lg" className="w-full" onClick={() => openPaywall("profile")}>
                See plans
              </Button>
            )}
            {manageable && (
              <Button size="lg" variant={paid ? "primary" : "secondary"} className="w-full" loading={opening} onClick={() => void manage()}>
                Manage Subscription
              </Button>
            )}
            <Button size="lg" variant="secondary" className="w-full" loading={busy} onClick={() => void restore()}>
              Restore Purchases
            </Button>
            {paid && <p className="px-1 text-[13px] text-fg-muted">Change plans or cancel with Manage Subscription. If you cancel, you keep your plan until the end of the period you paid for.</p>}
          </div>
        )}
        <p className="px-1 text-[13px] text-fg-muted">Search, barcodes, favorites and logging by hand work on every plan, including after free scans run out.</p>
      </div>
    </div>
  );
}
