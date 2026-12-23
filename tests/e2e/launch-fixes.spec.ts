/** Problems found in the review before the App Store launch, so they can't come back. */
import { expect, test as it } from "@playwright/test";
import { ANON, APP, as, food, person, rows, say, STACK, test, uniq, PASSWORD, type Person } from "./ios-helpers";

const patch = (table: string, p: Person, v: Record<string, unknown>) => rows(`${table}${table === "profiles" ? "?id" : "?user_id"}=eq.${p.id}`, { method: "PATCH", body: JSON.stringify(v) });
const planOf = async (p: Person) => (await rows<{ plan: string }>(`profiles?id=eq.${p.id}&select=plan`))[0].plan;
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();

it("a revoked invitation gives no admin rights", async ({ request }) => {
  const email = uniq("invited", "fuel.test");
  await rows("approved_emails", { method: "POST", body: JSON.stringify({ email, status: "revoked", grant_role: "super_admin" }) });
  const r = await request.post(`${STACK}/auth/v1/signup`, { headers: { apikey: ANON }, data: { email, password: PASSWORD } });
  expect(r.ok()).toBe(true);
  expect((await rows<{ role: string }>(`profiles?email=eq.${email}&select=role`))[0].role).toBe("user");
});

it("several scans sent at once can't use more than the free ones", async ({ request }) => {
  const p = await person("Racer");
  await patch("profiles", p, { trial_scan_limit: 1 });
  const all = await Promise.all(Array.from({ length: 6 }, () => as(request, p).post("/api/ai/text", say("two eggs"))));
  expect(all.map((r) => r.status()).sort()).toEqual([200, 402, 402, 402, 402, 402]);
});

it("fixing a scanned meal stays free after the last scan; turning a typed meal into an estimate doesn't", async ({ request }) => {
  const p = await person("Fixer");
  const me = as(request, p);
  const scanned = (await (await me.post("/api/ai/text", say("two eggs"))).json()).entry;
  const typed = (await (await me.post("/api/entries", food("Placeholder"))).json()).entry;
  await patch("profiles", p, { trial_scan_limit: 1 });
  const refused = await me.post(`/api/entries/${typed.id}/fix`, { text: "it was a chicken burrito with rice", version: typed.version });
  expect(refused.status()).toBe(402);
  expect((await me.post(`/api/entries/${scanned.id}/fix`, { text: "it had cheese on top", version: scanned.version })).status()).toBe(200);
  // Without AI: always free.
  expect((await me.post(`/api/entries/${typed.id}/fix`, { text: "this was 250 calories", version: typed.version })).status()).toBe(200);
});

it("changing the password ends the phone's background key, and only for that person", async ({ request }) => {
  const [a, b] = [await person("Lost"), await person("Kept")];
  const key = async (p: Person) => (await (await as(request, p).post("/api/device", { label: "iPhone" })).json()).key as string;
  const [ka, kb] = [await key(a), await key(b)];
  const today = (k: string) => request.get(`${APP}/api/today`, { headers: { authorization: `Bearer ${k}` } }).then((r) => r.status());
  expect([await today(ka), await today(kb)]).toEqual([200, 200]);
  const r = await request.put(`${STACK}/auth/v1/user`, { headers: { apikey: ANON, authorization: `Bearer ${a.token}` }, data: { password: "another-pass-1" } });
  expect(r.ok()).toBe(true);
  expect([await today(ka), await today(kb)]).toEqual([401, 200]);
  expect(await today(await key(a))).toBe(200);
});

it("paid access ends even if RevenueCat no longer knows the person", async ({ request }) => {
  const [gone, current] = [await person("Gone"), await person("Current")];
  for (const p of [gone, current]) {
    await patch("profiles", p, { plan: "monthly" });
    await rows("subscriptions", { method: "POST", body: JSON.stringify({ user_id: p.id, store: "app_store", product_id: "com.pointandeat.app.monthly", original_transaction_id: `gone-${p.id}`, status: "active", will_renew: true, current_period_end: p === gone ? daysAgo(40) : daysAgo(-10) }) });
  }
  await rows(`subscriptions?user_id=eq.${gone.id}`, { method: "PATCH", body: JSON.stringify({ updated_at: daysAgo(1) }) });
  for (const p of [gone, current]) await as(request, p).get("/api/me");
  expect(await planOf(gone)).toBe("trial");
  // An empty answer never ends a plan that is still paid for.
  await as(request, current).post("/api/billing/sync", {});
  expect(await planOf(current)).toBe("monthly");
});

it("the same Apple purchase synced by two accounts never moves one person's record", async ({ request }) => {
  const [a, b] = [await person("First"), await person("Second")];
  for (const p of [a, b]) {
    await test(`revenuecat/set?user=${p.id}&plan=monthly`);
    await as(request, p).post("/api/billing/sync", {});
  }
  for (const p of [a, b]) expect(await rows(`subscriptions?user_id=eq.${p.id}`)).toHaveLength(1);
});

it("a webhook that was stored but never applied is finished by RevenueCat's retry", async () => {
  const p = await person("Retry");
  const id = `half-${p.id}`;
  await test(`revenuecat/set?user=${p.id}&plan=monthly`);
  await rows("revenuecat_events", { method: "POST", body: JSON.stringify({ id, type: "INITIAL_PURCHASE", app_user_id: p.id, user_id: p.id, matched: true, payload: {} }) });
  const again = () => test(`revenuecat/webhook?type=INITIAL_PURCHASE&user=${p.id}&plan=monthly&id=${id}`).then((r) => r.body.answer.status);
  expect(await again()).toBe("processed");
  expect(await planOf(p)).toBe("monthly");
  expect(await rows(`revenue_transactions?user_id=eq.${p.id}`)).toHaveLength(1);
  expect(await again()).toBe("duplicate");
});

it("a very long food log is exported in full", async ({ request }) => {
  const p = await person("Archivist");
  const day = new Date().toLocaleDateString("en-CA");
  await rows("food_entries", {
    method: "POST",
    body: JSON.stringify(Array.from({ length: 1100 }, (_, i) => ({ user_id: p.id, client_request_id: crypto.randomUUID(), name: `Meal ${i}`, logged_at: new Date(Date.now() - (1100 - i) * 60_000).toISOString(), local_date: day, timezone: "UTC", meal_type: "snack", method: "manual", source: "manual" }))),
  });
  const csv = await (await as(request, p).get("/api/export?type=food_log")).text();
  expect(csv).toContain("Meal 1099,");
  expect(csv.trim().split("\n")).toHaveLength(1101);
});
