"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, X } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button, Card, Skeleton } from "@/components/ui/primitives";
import { Sheet } from "@/components/ui/sheet";
import { api, haptic } from "@/lib/client/api";
import { useMe } from "@/lib/client/hooks";
import { closePaywall, openPaywall, usePaywall, type PaywallReason } from "@/lib/client/paywall";
import { NATIVE } from "@/lib/native/flag";
import { native } from "@/lib/native/native";
import { isPaid, PURCHASE_MESSAGES, purchaseCode, setPurchaser, unlock, type PlanOffer } from "@/lib/native/purchases";
import { SITE_URL } from "@/lib/site/config";

const INCLUDED = ["Photo scans of meals, after your free scans", "Nutrition label scans", "Logging by describing or speaking"];

/** What the App Store is selling, in this person's currency. */
export function usePlans(userId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ["plans", userId],
    enabled: NATIVE && enabled && Boolean(userId),
    staleTime: 10 * 60_000,
    retry: 1,
    queryFn: async () => {
      await setPurchaser(userId!); // does nothing when already set; heals a start without a connection
      return (await native()).Purchases.plans({ userId: userId! });
    },
  });
}

/** Restore, shared by the plans sheet and the Plan page. */
export function useRestore() {
  const qc = useQueryClient();
  const me = useMe();
  const [busy, setBusy] = useState(false);
  const restore = async (): Promise<boolean> => {
    const userId = me.data?.profile.id;
    if (!userId) return false;
    setBusy(true);
    try {
      await setPurchaser(userId);
      const { found } = await (await native()).Purchases.restore({ userId });
      if (!found) return void toast.message("No active subscription was found for this Apple Account."), false;
      if (await unlock(qc, userId)) return haptic("success"), void toast.success("Your plan is active."), true;
      toast.message("We found your subscription and are still confirming it. This finishes by itself.");
      return false;
    } catch (e) {
      const code = purchaseCode(e);
      if (code !== "canceled") toast.error(code === "failed" ? "Couldn't restore right now. Please try again." : PURCHASE_MESSAGES[code]);
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { restore, busy };
}

const TITLE: Record<PaywallReason, string> = { trial_ended: "You've used your free scans", scan: "You've used your free scans", low_scans: "Keep scanning", profile: "Plans" };

/** Mounted once in the app shell. */
export function Paywall() {
  const reason = usePaywall();
  const me = useMe();
  const qc = useQueryClient();
  const userId = me.data?.profile.id;
  const plan = me.data?.plan;
  const open = reason !== null && Boolean(plan) && plan!.plan === "trial";
  const plans = usePlans(userId, open);
  const { restore, busy: restoring } = useRestore();
  const [buying, setBuying] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    if (reason && plan && plan.plan !== "trial") closePaywall(); // became active, or never needed one
  }, [reason, plan]);
  useEffect(() => {
    if (!open) return;
    setNotice(null);
    // The keyboard and the "no scans left" message of the screen behind would cover the plans.
    void native().then(({ Keyboard }) => Keyboard.hide()).catch(() => undefined);
    const quiet = setTimeout(() => toast.dismiss(), 60);
    void qc.invalidateQueries({ queryKey: ["me"] }); // the number of scans left may be out of date
    // The server counts "trial_ended" itself, when it refuses the scan.
    if (reason !== "trial_ended") void api("/api/billing/sync", { method: "PUT", json: { placement: reason } }).catch(() => undefined);
    return () => clearTimeout(quiet);
  }, [open, reason, qc]);

  const buy = async (offer: PlanOffer) => {
    setBuying(offer.id);
    setNotice(null);
    try {
      await (await native()).Purchases.purchase({ userId: userId!, id: offer.id });
      setConfirming(true);
      if (await unlock(qc, userId!)) {
        haptic("success");
        toast.success("Your plan is active. Thank you!");
        closePaywall();
      } else setNotice("Your purchase went through. We're still confirming it, which finishes by itself. You don't need to buy again.");
    } catch (e) {
      const code = purchaseCode(e);
      if (code === "already" && (await restore())) return closePaywall();
      if (code !== "canceled" && code !== "already") setNotice(PURCHASE_MESSAGES[code]);
    } finally {
      setConfirming(false);
      setBuying(null);
    }
  };

  const busy = buying !== null || restoring;
  const link = "font-semibold text-primary underline dark:text-primary-bright";
  return (
    <Sheet open={open} onOpenChange={(o) => !o && closePaywall()} title={TITLE[reason ?? "profile"]} description="Pick a plan to keep using AI scans, or carry on without one." onClose={closePaywall}>
      <div className="space-y-4 pb-2" data-testid="paywall">
        <ul className="space-y-1.5 text-[15px]">
          {INCLUDED.map((t) => (
            <li key={t} className="flex gap-2">
              <Check className="mt-0.5 h-5 w-5 shrink-0 text-success" aria-hidden /> {t}
            </li>
          ))}
        </ul>
        <p className="text-[13px] text-fg-muted">AI use has a monthly limit, set well above everyday logging. It resets on the 1st, and Profile → Plan shows how much you&apos;ve used.</p>

        {notice && (
          <p role="status" className="rounded-2xl bg-warning/10 p-3 text-sm" data-testid="paywall-notice">
            {notice}
          </p>
        )}

        {plans.data ? (
          <div className="space-y-3">
            {[...plans.data.plans]
              .sort((a) => (a.plan === "annual" ? -1 : 1))
              .map((o) => (
                <Card key={o.id} className="space-y-3 p-4" data-testid={`plan-${o.plan}`}>
                  <div>
                    <div className="font-semibold">{o.plan === "annual" ? "Point & Eat Annual" : "Point & Eat Monthly"}</div>
                    <div className="font-display text-2xl font-bold">
                      {o.price} <span className="text-base font-semibold">per {o.plan === "annual" ? "year" : "month"}</span>
                    </div>
                    <div className="text-[13px] text-fg-muted">{o.plan === "annual" ? `Billed once a year${o.perMonth ? `. Works out to ${o.perMonth} a month` : ""}.` : "Billed every month."}</div>
                  </div>
                  <Button size="lg" className="w-full" loading={buying === o.id} disabled={busy} onClick={() => void buy(o)}>
                    {confirming && buying === o.id ? "Confirming…" : `Subscribe for ${o.price} a ${o.plan === "annual" ? "year" : "month"}`}
                  </Button>
                </Card>
              ))}
          </div>
        ) : plans.isError ? (
          <Card className="space-y-3 p-4 text-center text-sm text-fg-muted" data-testid="plans-error">
            <p>{purchaseCode(plans.error) === "offline" ? PURCHASE_MESSAGES.offline : PURCHASE_MESSAGES.unavailable}</p>
            <Button variant="secondary" className="w-full" loading={plans.isFetching} onClick={() => void plans.refetch()}>
              Try again
            </Button>
          </Card>
        ) : (
          <>
            <Skeleton className="h-40 rounded-[var(--radius-card)]" />
            <Skeleton className="h-40 rounded-[var(--radius-card)]" />
          </>
        )}

        <Button variant="secondary" size="lg" className="w-full" disabled={busy} onClick={closePaywall}>
          Not now
        </Button>
        <p className="text-center text-[13px] text-fg-muted">Search, barcodes, favorites, meals you&apos;ve saved and logging by hand stay free.</p>

        <div className="space-y-2 text-[13px] leading-relaxed text-fg-muted">
          <p>Payment is charged to your Apple Account when you confirm. The subscription renews automatically at the same price and length unless you cancel at least 24 hours before the current period ends. Manage or cancel it in Settings → your name → Subscriptions.</p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-x-5 text-sm">
          <button className={`min-h-11 ${link}`} disabled={busy} onClick={() => void restore().then((ok) => ok && closePaywall())}>
            {restoring ? "Restoring…" : "Restore Purchases"}
          </button>
          <a className={`flex min-h-11 items-center ${link}`} href={`${SITE_URL}/terms`}>
            Terms of Service
          </a>
          <a className={`flex min-h-11 items-center ${link}`} href={`${SITE_URL}/privacy`}>
            Privacy Policy
          </a>
        </div>
      </div>
    </Sheet>
  );
}

const LOW_KEY = "pe-low-scans-hidden";
/** On Home when free scans are running out: at 10, 5 and 1 left. Can be put away each time. */
export function LowScans() {
  const me = useMe();
  const left = me.data?.plan?.remaining;
  const level = left == null || left < 1 ? null : left <= 1 ? 1 : left <= 5 ? 5 : left <= 10 ? 10 : null;
  const [hidden, setHidden] = useState(() => {
    try {
      return Number(localStorage.getItem(LOW_KEY) ?? 99);
    } catch {
      return 99;
    }
  });
  if (level === null || level >= hidden) return null;
  const hide = () => {
    setHidden(level);
    try {
      localStorage.setItem(LOW_KEY, String(level));
    } catch {
      /* ignore */
    }
  };
  return (
    <div className="flex items-center gap-1 rounded-2xl bg-card pl-4 text-sm shadow-[var(--shadow)]" data-testid="low-scans">
      <span className="flex-1 py-3">
        {left} free {left === 1 ? "scan" : "scans"} left
      </span>
      {NATIVE && (
        <button className="h-11 px-2 font-semibold text-primary dark:text-primary-bright" onClick={() => openPaywall("low_scans")}>
          See plans
        </button>
      )}
      <button className="flex h-11 w-11 items-center justify-center text-fg-subtle" aria-label="Hide" onClick={hide}>
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
