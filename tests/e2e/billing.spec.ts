/**
 * Subscriptions end to end on the local stack, with RevenueCat's stand-in
 * (scripts/local-stack/revenuecat.mjs). The rule under test: only what
 * RevenueCat tells our server counts, whatever order it arrives in.
 */
import { expect, test as it } from "@playwright/test";
import { as, person, rows, say, test, CRON_SECRET, type Person } from "./ios-helpers";

const rc = (what: string, q: Record<string, string | number>) => test(`revenuecat/${what}?${new URLSearchParams(Object.fromEntries(Object.entries(q).map(([k, v]) => [k, String(v)])))}`);
/** RevenueCat knows about a purchase. */
const store = (p: Person, q: Record<string, string | number> = {}) => rc("set", { user: p.id, ...q });
const hook = async (p: Person, type: string, q: Record<string, string | number> = {}) => {
  const r = await rc("webhook", { user: p.id, type, ...q });
  expect(r.body.status).toBe(200);
  return r.body.answer as { status: string };
};
const plan = async (p: Person) => (await rows<{ plan: string }>(`profiles?id=eq.${p.id}&select=plan`))[0].plan;
const subs = (p: Person) => rows<{ status: string; product_id: string; original_transaction_id: string; will_renew: boolean }>(`subscriptions?user_id=eq.${p.id}&select=*`);
const setPlan = (p: Person, v: Record<string, unknown>) => rows(`profiles?id=eq.${p.id}`, { method: "PATCH", body: JSON.stringify(v) });

it.describe.configure({ mode: "default" });

it("unlocks right after a purchase, before any webhook, and only for the buyer", async ({ request }) => {
  const [a, b] = [await person("Buyer"), await person("Bystander")];
  await setPlan(a, { trial_scan_limit: 0 });
  const refused = await as(request, a).post("/api/ai/text", say("two eggs"));
  expect(refused.status()).toBe(402);
  expect((await refused.json()).code).toBe("ai_trial_ended");

  // Asking isn't enough, whatever the phone claims.
  const claim = await as(request, a).post("/api/billing/sync", { plan: "annual", active: true });
  expect((await claim.json()).plan.plan).toBe("trial");

  await store(a, { plan: "annual", days: 365 });
  const r = await (await as(request, a).post("/api/billing/sync", {})).json();
  expect(r.plan).toMatchObject({ plan: "annual", remaining: null, subscription: { status: "active", will_renew: true, store: "app_store" } });
  expect((await as(request, a).post("/api/ai/text", say("two eggs"))).status()).toBe(200);
  expect(await plan(b)).toBe("trial");
  expect((await as(request, null).post("/api/billing/sync", {})).status()).toBe(401);

  // The webhook arrives afterwards, twice: one subscription and one payment.
  const first = await hook(a, "INITIAL_PURCHASE", { plan: "annual", days: 365, id: `late-${a.id}` });
  expect(first.status).toBe("processed");
  expect((await hook(a, "INITIAL_PURCHASE", { plan: "annual", days: 365, id: `late-${a.id}` })).status).toBe("duplicate");
  const s = await subs(a);
  expect(s).toHaveLength(1);
  expect(s[0].original_transaction_id).toBe(`test-${a.id}`);
  expect(await rows(`revenue_transactions?user_id=eq.${a.id}`)).toHaveLength(1);
});

it("cancel keeps the plan to the end; a refund ends it; an old renewal can't bring it back", async () => {
  const a = await person("Cancels");
  await store(a);
  await hook(a, "INITIAL_PURCHASE");
  await store(a, { canceled: 1 });
  await hook(a, "CANCELLATION", { reason: "UNSUBSCRIBE" });
  expect(await plan(a)).toBe("monthly");
  expect((await subs(a))[0]).toMatchObject({ status: "cancelled_pending", will_renew: false });
  await store(a, { refunded: 1 });
  await hook(a, "CANCELLATION", { reason: "CUSTOMER_SUPPORT" });
  expect(await plan(a)).toBe("trial");
  await hook(a, "RENEWAL", { at: Date.now() - 600_000 });
  expect(await plan(a)).toBe("trial");
});

it("an old event can't undo a newer one even when RevenueCat can't be reached", async () => {
  const a = await person("Offline");
  await store(a);
  await hook(a, "INITIAL_PURCHASE", { at: Date.now() - 60_000 });
  await rc("down", { on: 1 });
  try {
    await hook(a, "EXPIRATION", { days: -1 });
    expect(await plan(a)).toBe("trial");
    await hook(a, "RENEWAL", { at: Date.now() - 30_000 });
    expect(await plan(a)).toBe("trial");
  } finally {
    await rc("down", { on: 0 });
  }
});

it("a failed payment keeps access during grace, then ends, then comes back when paid", async ({ request }) => {
  const a = await person("Grace");
  await store(a);
  await hook(a, "INITIAL_PURCHASE");
  await store(a, { days: -1, billing: 1, grace: 10 });
  await hook(a, "BILLING_ISSUE", { days: -1 });
  const during = (await (await as(request, a).get("/api/me")).json()).plan;
  expect(during).toMatchObject({ plan: "monthly", subscription: { status: "in_grace" } });
  await store(a, { days: -12, billing: 1 });
  await hook(a, "EXPIRATION", { days: -12 });
  const after = (await (await as(request, a).get("/api/me")).json()).plan;
  expect(after.plan).toBe("trial");
  expect(["billing_issue", "expired"]).toContain(after.subscription.status);
  await store(a, { days: 30 });
  await hook(a, "RENEWAL");
  expect(await plan(a)).toBe("monthly");
});

it("changing from monthly to annual leaves one working plan", async ({ request }) => {
  const a = await person("Upgrades");
  await store(a);
  await hook(a, "INITIAL_PURCHASE");
  await store(a, { plan: "annual", days: 365 });
  const r = await (await as(request, a).post("/api/billing/sync", {})).json();
  expect(r.plan).toMatchObject({ plan: "annual", subscription: { product_id: "com.pointandeat.app.annual" } });
  await hook(a, "RENEWAL", { plan: "annual", days: 365 });
  expect(await plan(a)).toBe("annual");
  expect((await subs(a)).filter((s) => s.status === "active")).toHaveLength(1);
});

it("a lost ending is noticed when the app opens, and by the daily check", async ({ request }) => {
  const [a, b] = [await person("LostA"), await person("LostB")];
  for (const p of [a, b]) {
    await store(p);
    await hook(p, "INITIAL_PURCHASE");
    await store(p, { days: -3 });
    await rows(`subscriptions?user_id=eq.${p.id}`, { method: "PATCH", body: JSON.stringify({ current_period_end: new Date(Date.now() - 3 * 86_400_000).toISOString(), updated_at: new Date(Date.now() - 3_600_000).toISOString() }) });
  }
  expect((await (await as(request, a).get("/api/me")).json()).plan.plan).toBe("trial");
  expect(await plan(b)).toBe("monthly");
  const cron = await request.get("http://localhost:3100/api/cron/cleanup", { headers: { authorization: `Bearer ${CRON_SECRET}` } });
  expect(cron.status()).toBe(200);
  expect(await plan(b)).toBe("trial");
});

it("full access given by an admin is never taken away, and a plan set by hand stays", async ({ request }) => {
  const [a, b] = [await person("Comp"), await person("ByHand")];
  await setPlan(a, { plan: "comp" });
  await store(a, { days: -5 });
  await hook(a, "EXPIRATION", { days: -5 });
  expect((await (await as(request, a).post("/api/billing/sync", {})).json()).plan).toMatchObject({ plan: "comp", subscription: null });
  await setPlan(b, { plan: "annual" });
  expect((await (await as(request, b).get("/api/me")).json()).plan.plan).toBe("annual");
});

it("a subscription moved to another account moves the access with it", async () => {
  const [a, b] = [await person("From"), await person("To")];
  await store(a, { otid: `move-${a.id}` });
  await hook(a, "INITIAL_PURCHASE", { otid: `move-${a.id}` });
  await rc("transfer", { mode: "transfer" });
  await store(a, { days: -1, otid: `move-${a.id}` });
  await store(b, { otid: `move-${a.id}` });
  await hook(a, "TRANSFER", { to: b.id });
  await rc("transfer", { mode: "keep" });
  expect(await plan(a)).toBe("trial");
  expect(await plan(b)).toBe("monthly");
});

it("webhooks need the secret, and the app can't change a plan directly", async ({ request }) => {
  const a = await person("Sneaky");
  const bad = await request.post("http://localhost:3100/api/webhooks/revenuecat", { headers: { authorization: "wrong" }, data: { event: { id: "x", type: "INITIAL_PURCHASE", app_user_id: a.id } } });
  expect(bad.status()).toBe(401);
  await as(request, a).put("/api/me", { plan: "comp" });
  expect(await plan(a)).toBe("trial");
});
