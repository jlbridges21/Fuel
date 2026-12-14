import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checkWebhookAuth } from "@/lib/ops/billing/auth";
import { billingPeriodOf, candidateUserIds, feeRateFor, mapRevenueCatEvent, mapStore, planForPeriod, splitAmount } from "@/lib/ops/billing/mapper";
import { classifyMovement, computeLtv, grossMargin, monthlyAmount, monthlyChurnRate, summariseMovements } from "@/lib/ops/billing/math";
import { mapSubscriberSnapshot } from "@/lib/ops/billing/snapshot";
import type { RcWebhookBody, StoreFees } from "@/lib/ops/billing/types";

const FIX = path.resolve(__dirname, "../fixtures/revenuecat");
const fx = (name: string): RcWebhookBody => JSON.parse(readFileSync(path.join(FIX, `${name}.json`), "utf8")) as RcWebhookBody;
const FEES: StoreFees = { app_store: 0.15, play_store: 0.15, stripe: 0.03, other: 0 };
const USER = "5b0f1c1e-7a6d-4b8e-9c2a-1d3e4f5a6b7c";

describe("RevenueCat fixtures", () => {
  it("every fixture is a well-formed webhook body with a unique event id", () => {
    const files = readdirSync(FIX).filter((f) => f.endsWith(".json"));
    expect(files.length).toBeGreaterThanOrEqual(20);
    const ids = new Set<string>();
    for (const f of files) {
      const b = JSON.parse(readFileSync(path.join(FIX, f), "utf8")) as RcWebhookBody;
      expect(b.api_version).toBe("1.0");
      expect(typeof b.event.id).toBe("string");
      expect(typeof b.event.type).toBe("string");
      ids.add(b.event.id);
    }
    expect(ids.size).toBe(files.length);
  });
});

describe("webhook Authorization check", () => {
  it("accepts the secret with or without Bearer", () => {
    expect(checkWebhookAuth("s3cret-value", "s3cret-value")).toBe(true);
    expect(checkWebhookAuth("Bearer s3cret-value", "s3cret-value")).toBe(true);
    expect(checkWebhookAuth("bearer   s3cret-value ", "s3cret-value")).toBe(true);
    expect(checkWebhookAuth("s3cret-value", "Bearer s3cret-value")).toBe(true);
  });
  it("rejects wrong, missing, empty and prefix-only values", () => {
    expect(checkWebhookAuth("s3cret-valuE", "s3cret-value")).toBe(false);
    expect(checkWebhookAuth("s3cret", "s3cret-value")).toBe(false);
    expect(checkWebhookAuth(null, "s3cret-value")).toBe(false);
    expect(checkWebhookAuth("Bearer ", "s3cret-value")).toBe(false);
    expect(checkWebhookAuth("anything", undefined)).toBe(false);
    expect(checkWebhookAuth("", "")).toBe(false);
  });
});

describe("mapper helpers", () => {
  it("maps stores", () => {
    expect(mapStore("APP_STORE")).toBe("app_store");
    expect(mapStore("PLAY_STORE")).toBe("play_store");
    expect(mapStore("STRIPE")).toBe("stripe");
    expect(mapStore("RC_BILLING")).toBe("stripe");
    expect(mapStore("PROMOTIONAL")).toBe("promotional");
    expect(mapStore("MAC_APP_STORE")).toBe("mac_app_store");
    expect(mapStore("AMAZON")).toBe("amazon");
    expect(mapStore("ROKU")).toBe("other");
    expect(mapStore(null)).toBe("other");
  });
  it("derives billing period from product id, then from the purchase span", () => {
    expect(billingPeriodOf("pe_annual")).toBe("annual");
    expect(billingPeriodOf("com.pointandeat.pro.yearly")).toBe("annual");
    expect(billingPeriodOf("pe_annual:annual-base")).toBe("annual");
    expect(billingPeriodOf("pe_monthly")).toBe("monthly");
    expect(billingPeriodOf("pro_weekly")).toBe("weekly");
    expect(billingPeriodOf("pe_lifetime")).toBe("lifetime");
    const t = Date.UTC(2026, 0, 1);
    expect(billingPeriodOf("pro", t, t + 365 * 86_400_000)).toBe("annual");
    expect(billingPeriodOf("pro", t, t + 31 * 86_400_000)).toBe("monthly");
    expect(billingPeriodOf("pro", t, t + 7 * 86_400_000)).toBe("weekly");
    expect(billingPeriodOf("pro", t, null, true)).toBe("lifetime");
    expect(billingPeriodOf("pro")).toBeNull();
    expect(planForPeriod("weekly")).toBe("monthly");
    expect(planForPeriod("lifetime")).toBe("annual");
  });
  it("computes store fees from settings or RevenueCat's takehome", () => {
    expect(feeRateFor("app_store", FEES)).toBe(0.15);
    expect(feeRateFor("mac_app_store", FEES)).toBe(0.15);
    expect(feeRateFor("stripe", FEES)).toBe(0.03);
    expect(feeRateFor("promotional", FEES)).toBe(0);
    expect(feeRateFor("app_store", FEES, 0.7)).toBeCloseTo(0.3, 10);
    expect(feeRateFor("app_store", FEES, 0)).toBe(0.15); // nonsense takehome ignored
    expect(splitAmount(9.99, 0.15)).toEqual({ gross_usd: 9.99, store_fee_usd: 1.4985, net_usd: 8.4915 });
    expect(splitAmount(-9.99, 0.15)).toEqual({ gross_usd: -9.99, store_fee_usd: -1.4985, net_usd: -8.4915 });
  });
  it("finds candidate profile ids (uuid only, priority order)", () => {
    expect(candidateUserIds(fx("initial_purchase").event)).toEqual([USER]);
    expect(candidateUserIds(fx("unknown_user").event)).toEqual([]);
    expect(candidateUserIds(fx("transfer").event)).toEqual(["8d2e3f4a-1b2c-4d5e-8f9a-0b1c2d3e4f5a"]);
    expect(candidateUserIds({ id: "x", type: "RENEWAL", app_user_id: "$RCAnonymousID:1", aliases: [USER.toUpperCase()] })).toEqual([USER]);
  });
});

describe("mapRevenueCatEvent", () => {
  it("INITIAL_PURCHASE (paid): active subscription, transaction with settings fee, monthly plan, started + converted for a trial user", () => {
    const m = mapRevenueCatEvent(fx("initial_purchase").event, FEES, { currentPlan: "trial", hasPriorPaid: false });
    expect(m.action).toBe("apply");
    expect(m.subscription).toMatchObject({ store: "app_store", original_transaction_id: "2000000812345678", product_id: "pe_monthly", status: "active", billing_period: "monthly", period_type: "normal", price_usd: 9.99, currency: "USD", will_renew: true, environment: "PRODUCTION" });
    expect(m.subscription?.first_paid_at).toBe("2026-12-01T15:00:00.000Z");
    expect(m.transaction).toMatchObject({ rc_event_id: "E1-INITIAL", gross_usd: 9.99, store_fee_usd: 1.4985, net_usd: 8.4915, is_refund: false, environment: "PRODUCTION" });
    expect(m.planChange).toEqual({ to: "monthly" });
    expect(m.events.map((e) => e.name)).toEqual(["subscription_started", "trial_converted"]);
    expect(m.events[0].dedupeKey).toBe("rc:E1-INITIAL:subscription_started");
    expect(m.events[1].dedupeKey).toBe("rc:E1-INITIAL:trial_converted");
  });
  it("INITIAL_PURCHASE by someone who already paid before: no second trial_converted", () => {
    const m = mapRevenueCatEvent(fx("initial_purchase").event, FEES, { currentPlan: "trial", hasPriorPaid: true });
    expect(m.events.map((e) => e.name)).toEqual(["subscription_started"]);
    const comp = mapRevenueCatEvent(fx("initial_purchase").event, FEES, { currentPlan: "comp" });
    expect(comp.events.map((e) => e.name)).toEqual(["subscription_started"]);
  });
  it("INITIAL_PURCHASE (store trial): trialing, no revenue, annual access, no started event yet", () => {
    const m = mapRevenueCatEvent(fx("initial_purchase_trial").event, FEES, { currentPlan: "trial" });
    expect(m.subscription).toMatchObject({ status: "trialing", period_type: "trial", billing_period: "annual" });
    expect(m.subscription?.first_paid_at).toBeUndefined();
    expect(m.transaction).toBeNull();
    expect(m.planChange).toEqual({ to: "annual" });
    expect(m.events).toEqual([]);
  });
  it("RENEWAL: takehome-based fee, renewed event, keeps first_paid_at", () => {
    const m = mapRevenueCatEvent(fx("renewal").event, FEES, { hasPriorPaid: true, previousPeriodType: "normal" });
    expect(m.subscription).toMatchObject({ status: "active", will_renew: true });
    expect(m.subscription && "first_paid_at" in m.subscription).toBe(false);
    expect(m.transaction).toMatchObject({ gross_usd: 9.99, store_fee_usd: 1.4985, net_usd: 8.4915 });
    expect(m.events.map((e) => e.name)).toEqual(["subscription_renewed"]);
  });
  it("RENEWAL that converts a store trial: trial_converted + subscription_started", () => {
    const m = mapRevenueCatEvent(fx("renewal_trial_conversion").event, FEES, { hasPriorPaid: false, previousPeriodType: "trial" });
    expect(m.subscription).toMatchObject({ original_transaction_id: "2000000899990001", billing_period: "annual", first_paid_at: "2026-12-08T15:00:00.000Z" });
    expect(m.transaction).toMatchObject({ gross_usd: 59.99, net_usd: 50.9915 });
    expect(m.planChange).toEqual({ to: "annual" });
    expect(m.events.map((e) => e.name).sort()).toEqual(["subscription_renewed", "subscription_started", "trial_converted"]);
  });
  it("CANCELLATION (unsubscribe): cancelled_pending, access kept, cancelled event", () => {
    const m = mapRevenueCatEvent(fx("cancellation").event, FEES);
    expect(m.subscription).toMatchObject({ status: "cancelled_pending", will_renew: false, cancel_reason: "UNSUBSCRIBE" });
    expect(m.transaction).toBeNull();
    expect(m.planChange).toBeNull();
    expect(m.events.map((e) => e.name)).toEqual(["subscription_cancelled"]);
  });
  it("CANCELLATION with CUSTOMER_SUPPORT is a refund: negative transaction, plan back to trial", () => {
    const m = mapRevenueCatEvent(fx("refund").event, FEES);
    expect(m.subscription).toMatchObject({ status: "refunded", will_renew: false });
    expect(m.subscription?.refunded_at).toBe("2026-12-04T15:00:00.000Z");
    expect(m.transaction).toMatchObject({ is_refund: true, gross_usd: -9.99, store_fee_usd: -1.4985, net_usd: -8.4915 });
    expect(m.planChange).toEqual({ to: "trial" });
    expect(m.events.map((e) => e.name)).toEqual(["refunded"]);
    expect(m.events[0].props.amount_usd).toBe(9.99);
  });
  it("refund without a price uses the stored subscription price", () => {
    const e = { ...fx("refund").event, price: null };
    expect(mapRevenueCatEvent(e, FEES, { lastPriceUsd: 4.99 }).transaction).toMatchObject({ gross_usd: -4.99, is_refund: true });
    expect(mapRevenueCatEvent(e, FEES).transaction).toBeNull();
  });
  it("UNCANCELLATION: active again", () => {
    const m = mapRevenueCatEvent(fx("uncancellation").event, FEES);
    expect(m.subscription).toMatchObject({ status: "active", will_renew: true, cancelled_at: null, cancel_reason: null });
    expect(m.events.map((e) => e.name)).toEqual(["subscription_uncancelled"]);
  });
  it("NON_RENEWING_PURCHASE: lifetime, revenue recorded, annual access", () => {
    const m = mapRevenueCatEvent(fx("non_renewing_purchase").event, FEES, { currentPlan: "trial" });
    expect(m.subscription).toMatchObject({ billing_period: "lifetime", will_renew: false, status: "active" });
    expect(m.transaction).toMatchObject({ gross_usd: 99.99, billing_period: "lifetime" });
    expect(m.planChange).toEqual({ to: "annual" });
    expect(m.events.map((e) => e.name)).toEqual(["subscription_started", "trial_converted"]);
  });
  it("EXPIRATION: expired, plan back to trial", () => {
    const m = mapRevenueCatEvent(fx("expiration").event, FEES);
    expect(m.subscription).toMatchObject({ status: "expired", will_renew: false });
    expect(m.planChange).toEqual({ to: "trial" });
    expect(m.events.map((e) => e.name)).toEqual(["subscription_expired"]);
  });
  it("BILLING_ISSUE: in_grace with a grace period, billing_issue without", () => {
    const g = mapRevenueCatEvent(fx("billing_issue").event, FEES);
    expect(g.subscription).toMatchObject({ status: "in_grace", billing_issue_at: "2026-12-31T15:00:00.000Z", current_period_end: "2027-01-16T15:00:00.000Z" });
    expect(g.planChange).toBeNull();
    expect(g.events.map((e) => e.name)).toEqual(["billing_issue"]);
    const n = mapRevenueCatEvent(fx("billing_issue_no_grace").event, FEES);
    expect(n.subscription?.status).toBe("billing_issue");
  });
  it("PRODUCT_CHANGE: event only (the new charge arrives separately)", () => {
    const m = mapRevenueCatEvent(fx("product_change").event, FEES);
    expect(m.subscription).toBeNull();
    expect(m.transaction).toBeNull();
    expect(m.events[0]).toMatchObject({ name: "subscription_product_changed", props: { from_product: "pe_monthly", to_product: "pe_annual" } });
  });
  it("SUBSCRIPTION_PAUSED: paused, no plan change", () => {
    const m = mapRevenueCatEvent(fx("subscription_paused").event, FEES);
    expect(m.subscription).toMatchObject({ status: "paused", store: "play_store", will_renew: false });
    expect(m.planChange).toBeNull();
  });
  it("TRANSFER: returns from/to ids", () => {
    const m = mapRevenueCatEvent(fx("transfer").event, FEES);
    expect(m.action).toBe("apply");
    expect(m.transfer).toEqual({ from: [USER], to: ["8d2e3f4a-1b2c-4d5e-8f9a-0b1c2d3e4f5a", "$RCAnonymousID:77aa88bb99cc"] });
    expect(m.subscription).toBeNull();
  });
  it("TEMPORARY_ENTITLEMENT_GRANT: access only", () => {
    const m = mapRevenueCatEvent(fx("temporary_entitlement_grant").event, FEES);
    expect(m.planChange).toEqual({ to: "monthly" });
    expect(m.transaction).toBeNull();
  });
  it("SUBSCRIPTION_EXTENDED: new period end", () => {
    const m = mapRevenueCatEvent(fx("subscription_extended").event, FEES);
    expect(m.subscription).toMatchObject({ status: "active", current_period_end: "2027-01-07T15:00:00.000Z" });
  });
  it("TEST and unknown types are stored only", () => {
    expect(mapRevenueCatEvent(fx("test").event, FEES).action).toBe("store_only");
    const u = mapRevenueCatEvent({ id: "x", type: "SOMETHING_NEW" }, FEES);
    expect(u.action).toBe("store_only");
    expect(u.notes[0]).toMatch(/Unhandled/);
  });
  it("sandbox: stored as SANDBOX, plan still updates, no analytics events", () => {
    const m = mapRevenueCatEvent(fx("sandbox_purchase").event, FEES, { currentPlan: "trial" });
    expect(m.environment).toBe("SANDBOX");
    expect(m.subscription?.environment).toBe("SANDBOX");
    expect(m.transaction?.environment).toBe("SANDBOX");
    expect(m.planChange).toEqual({ to: "monthly" });
    expect(m.events).toEqual([]);
  });
  it("non-USD purchase uses RevenueCat's USD price, keeps the local price", () => {
    const m = mapRevenueCatEvent(fx("non_usd_purchase").event, FEES);
    expect(m.subscription).toMatchObject({ store: "play_store", price_usd: 64.79, price_local: 59.99, currency: "EUR", billing_period: "annual" });
    expect(m.transaction).toMatchObject({ gross_usd: 64.79, store_fee_usd: 9.7185, net_usd: 55.0715 });
  });
  it("unknown user still maps (applied later once matched)", () => {
    const m = mapRevenueCatEvent(fx("unknown_user").event, FEES);
    expect(m.action).toBe("apply");
    expect(candidateUserIds(fx("unknown_user").event)).toEqual([]);
  });
});

describe("revenue math", () => {
  it("normalises prices to MRR", () => {
    expect(monthlyAmount("monthly", 9.99)).toBe(9.99);
    expect(monthlyAmount("annual", 120)).toBe(10);
    expect(monthlyAmount("weekly", 3)).toBe(13);
    expect(monthlyAmount("lifetime", 99)).toBe(0);
  });
  it("classifies MRR movements and reconciles the waterfall", () => {
    expect(classifyMovement(0, 10, false)).toEqual({ kind: "new", amount: 10 });
    expect(classifyMovement(0, 10, true)).toEqual({ kind: "reactivated", amount: 10 });
    expect(classifyMovement(10, 0, true)).toEqual({ kind: "churned", amount: 10 });
    expect(classifyMovement(5, 10, true)).toEqual({ kind: "expansion", amount: 5 });
    expect(classifyMovement(10, 5, true)).toEqual({ kind: "contraction", amount: 5 });
    expect(classifyMovement(10, 10, true).kind).toBe("retained");
    const t = summariseMovements([
      { start: 0, end: 10, paidBefore: false },
      { start: 0, end: 5, paidBefore: true },
      { start: 10, end: 0, paidBefore: true },
      { start: 10, end: 12.5, paidBefore: true },
      { start: 10, end: 2.5, paidBefore: true },
      { start: 7, end: 7, paidBefore: true },
    ]);
    expect(t).toEqual({ starting: 37, new: 10, reactivated: 5, expansion: 2.5, contraction: 7.5, churned: 10, ending: 37 });
    expect(t.starting + t.new + t.reactivated + t.expansion - t.contraction - t.churned).toBeCloseTo(t.ending, 10);
  });
  it("converts churn to a monthly rate", () => {
    expect(monthlyChurnRate(0.1, 30)).toBeCloseTo(0.1, 10);
    expect(monthlyChurnRate(0.19, 60)).toBeCloseTo(1 - Math.sqrt(0.81), 10);
    expect(monthlyChurnRate(null, 30)).toBeNull();
    expect(monthlyChurnRate(0.1, 0)).toBeNull();
  });
  it("LTV = ARPU × gross margin ÷ monthly churn", () => {
    expect(grossMargin(100, 20)).toBeCloseTo(0.8, 10);
    expect(grossMargin(0, 5)).toBeNull();
    expect(computeLtv(10, 0.8, 0.05)).toBeCloseTo(160, 10);
    expect(computeLtv(10, 0.8, 0)).toBeNull();
    expect(computeLtv(null, 0.8, 0.05)).toBeNull();
  });
});

describe("subscriber snapshot (Sync now)", () => {
  const now = new Date("2026-12-14T12:00:00Z");
  it("maps statuses, never invents USD prices, derives the plan from entitlements", () => {
    const snap = mapSubscriberSnapshot(
      {
        subscriber: {
          entitlements: { pro: { expires_date: "2027-12-01T00:00:00Z", purchase_date: "2026-12-01T00:00:00Z", product_identifier: "pe_annual" } },
          subscriptions: {
            pe_annual: { store: "app_store", period_type: "normal", purchase_date: "2026-12-01T00:00:00Z", original_purchase_date: "2026-12-01T00:00:00Z", expires_date: "2027-12-01T00:00:00Z", price: { amount: 59.99, currency: "USD" } },
            pe_monthly: { store: "play_store", period_type: "normal", purchase_date: "2026-10-01T00:00:00Z", expires_date: "2026-11-01T00:00:00Z", price: { amount: 9.99, currency: "EUR" } },
            pe_monthly_b: { store: "app_store", period_type: "normal", purchase_date: "2026-12-01T00:00:00Z", expires_date: "2026-12-31T00:00:00Z", billing_issues_detected_at: "2026-12-10T00:00:00Z", grace_period_expires_date: "2026-12-20T00:00:00Z", is_sandbox: true },
          },
        },
      },
      now,
    );
    const byId = Object.fromEntries(snap.rows.map((r) => [r.patch.product_id, r.patch]));
    expect(byId.pe_annual).toMatchObject({ status: "active", price_usd: 59.99, billing_period: "annual", store: "app_store" });
    expect(byId.pe_monthly).toMatchObject({ status: "expired", store: "play_store" });
    expect(byId.pe_monthly.price_usd).toBeUndefined();
    expect(byId.pe_monthly_b).toMatchObject({ status: "in_grace", environment: "SANDBOX" });
    expect(snap.plan).toBe("annual");
    expect(snap.activeEntitlements).toEqual(["pro"]);
  });
  it("no active entitlement → trial", () => {
    expect(mapSubscriberSnapshot({ subscriber: { entitlements: { pro: { expires_date: "2026-01-01T00:00:00Z", product_identifier: "pe_monthly" } }, subscriptions: {} } }, now).plan).toBe("trial");
  });
});

describe("plan reconciliation (comp is never overwritten)", () => {
  function fakeAdmin(profile: { plan: string } | null, subs: Array<{ billing_period: string; current_period_end: string | null }>) {
    const updates: unknown[] = [];
    const chain = (table: string) => {
      const q: Record<string, unknown> = {};
      let mode: "select" | "update" = "select";
      const self = new Proxy(q, {
        get(_t, prop: string) {
          if (prop === "then") {
            const data = table === "profiles" ? profile : subs;
            return (res: (v: unknown) => void) => res({ data: mode === "update" ? null : data, error: null });
          }
          if (prop === "maybeSingle") return () => Promise.resolve({ data: profile, error: null });
          if (prop === "update") {
            return (v: unknown) => {
              mode = "update";
              updates.push(v);
              return self;
            };
          }
          return () => self;
        },
      });
      return self;
    };
    return { client: { from: chain } as never, updates };
  }

  it("leaves comp alone even on a purchase or refund", async () => {
    const { reconcilePlan } = await import("@/lib/ops/billing/apply");
    for (const desired of ["monthly", "annual", "trial"] as const) {
      const { client, updates } = fakeAdmin({ plan: "comp" }, []);
      expect(await reconcilePlan(client, USER, desired)).toEqual({ before: "comp", after: "comp" });
      expect(updates).toEqual([]);
    }
  });
  it("downgrades to trial only when nothing else is active", async () => {
    const { reconcilePlan } = await import("@/lib/ops/billing/apply");
    const a = fakeAdmin({ plan: "monthly" }, []);
    expect(await reconcilePlan(a.client, USER, "trial")).toEqual({ before: "monthly", after: "trial" });
    expect(a.updates[0]).toMatchObject({ plan: "trial" });
    expect(a.updates[0]).not.toHaveProperty("trial_scan_limit");
    const b = fakeAdmin({ plan: "annual" }, [{ billing_period: "annual", current_period_end: "2099-01-01T00:00:00Z" }]);
    expect(await reconcilePlan(b.client, USER, "trial")).toEqual({ before: "annual", after: "annual" });
    expect(b.updates).toEqual([]);
  });
  it("upgrades trial → monthly on purchase", async () => {
    const { reconcilePlan } = await import("@/lib/ops/billing/apply");
    const a = fakeAdmin({ plan: "trial" }, []);
    expect(await reconcilePlan(a.client, USER, "monthly")).toEqual({ before: "trial", after: "monthly" });
  });
});

describe("POST /api/webhooks/revenuecat", () => {
  const ingest = vi.fn();
  beforeEach(() => {
    vi.resetModules();
    ingest.mockReset();
    vi.doMock("@/lib/ops/billing/apply", () => ({ ingestRevenueCatWebhook: ingest }));
    vi.doMock("@/lib/ops/state", () => ({ markRun: vi.fn().mockResolvedValue(undefined) }));
    vi.doMock("@/lib/api", () => ({ logAppError: vi.fn().mockResolvedValue(undefined) }));
  });
  afterEach(() => {
    delete process.env.REVENUECAT_WEBHOOK_AUTH;
    vi.doUnmock("@/lib/ops/billing/apply");
    vi.doUnmock("@/lib/ops/state");
    vi.doUnmock("@/lib/api");
  });
  const post = (auth: string | null, body: unknown) =>
    new Request("http://localhost/api/webhooks/revenuecat", { method: "POST", headers: auth ? { authorization: auth } : {}, body: JSON.stringify(body) });

  it("503 when not configured", async () => {
    const { POST } = await import("@/app/api/webhooks/revenuecat/route");
    const res = await POST(post("x", fx("test")));
    expect(res.status).toBe(503);
    expect((await res.json()).error).toMatch(/REVENUECAT_WEBHOOK_AUTH/);
  });
  it("401 on a wrong secret, 200 with Bearer or bare secret, duplicates are 200", async () => {
    process.env.REVENUECAT_WEBHOOK_AUTH = "rc-hook-secret";
    const { POST } = await import("@/app/api/webhooks/revenuecat/route");
    expect((await POST(post("Bearer nope", fx("test")))).status).toBe(401);
    expect(ingest).not.toHaveBeenCalled();
    ingest.mockResolvedValueOnce({ status: "processed", matched: true, userId: USER });
    expect((await POST(post("Bearer rc-hook-secret", fx("initial_purchase")))).status).toBe(200);
    ingest.mockResolvedValueOnce({ status: "duplicate", matched: true, userId: USER });
    const dup = await POST(post("rc-hook-secret", fx("initial_purchase")));
    expect(dup.status).toBe(200);
    expect((await dup.json()).status).toBe("duplicate");
    ingest.mockResolvedValueOnce({ status: "error", matched: true, userId: USER, error: "boom" });
    expect((await POST(post("rc-hook-secret", fx("renewal")))).status).toBe(200);
  });
  it("400 on a body without an event id", async () => {
    process.env.REVENUECAT_WEBHOOK_AUTH = "rc-hook-secret";
    const { POST } = await import("@/app/api/webhooks/revenuecat/route");
    expect((await POST(post("rc-hook-secret", { api_version: "1.0", event: { type: "TEST" } }))).status).toBe(400);
  });
});
