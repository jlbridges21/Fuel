import { expect, test } from "@playwright/test";
import { APP, as, food, person, rows, say, STACK, test as stack } from "./ios-helpers";

/** What the server does for the iPhone app: tokens, permission, limits, push and deletion. */

test("tokens work like cookies: same data rules, no access without one", async ({ playwright }) => {
  const request = await playwright.request.newContext(); // no cookies at all
  const [ann, ben] = [await person("ann"), await person("ben")];
  const made = await as(request, ann).post("/api/entries", food("Ann's soup", 210));
  expect(made.ok()).toBeTruthy();
  const { entry } = await made.json();
  expect((await as(request, ann).get(`/api/entries/${entry.id}`)).ok()).toBeTruthy();
  expect((await as(request, ben).get(`/api/entries/${entry.id}`)).status()).toBe(404);
  expect((await as(request, null).get("/api/me")).status()).toBe(401);
  expect((await request.get(`${APP}/api/me`, { headers: { authorization: `Bearer ${ann.token.slice(0, -4)}AAAA` } })).status()).toBe(401);
  // Not an administrator, by token either.
  expect((await as(request, ann).get("/api/admin/overview")).status()).toBeGreaterThanOrEqual(403);
  // A disabled account is refused at once, even with a valid token.
  await rows(`profiles?id=eq.${ann.id}`, { method: "PATCH", body: JSON.stringify({ status: "disabled" }) });
  const refused = await as(request, ann).get("/api/me");
  expect(refused.status()).toBe(403);
  expect((await refused.json()).error?.code ?? (await refused.json()).code).toBe("disabled");
});

test("only the app may call the API from another origin", async ({ request }) => {
  const preflight = (origin: string) => request.fetch(`${APP}/api/me`, { method: "OPTIONS", headers: { origin, "access-control-request-method": "GET", "access-control-request-headers": "authorization" } });
  const ours = await preflight("capacitor://localhost");
  expect(ours.headers()["access-control-allow-origin"]).toBe("capacitor://localhost");
  expect(ours.headers()["access-control-allow-headers"]).toMatch(/authorization/i);
  expect(ours.headers()["access-control-allow-credentials"]).toBeUndefined();
  for (const o of ["https://evil.example", "http://localhost", "null", "capacitor://evil"]) expect((await preflight(o)).headers()["access-control-allow-origin"], o).toBeUndefined();
});

test("AI is refused by the server until the person allows it, and again after they withdraw", async ({ request }) => {
  const p = as(request, await person("nora", "codes.test"));
  const ask = () => p.post("/api/ai/text", say("two eggs and toast"));
  const before = await ask();
  expect(before.status()).toBe(403);
  expect(JSON.stringify(await before.json())).toMatch(/permission/);
  const version = "2026-12-14";
  expect((await p.post("/api/consent", { kind: "ai_processing", granted: true, version: "2020-01-01" })).status()).toBe(409);
  expect((await p.post("/api/consent", { kind: "ai_processing", granted: true, version, source: "ios" })).ok()).toBeTruthy();
  expect((await ask()).ok()).toBeTruthy();
  expect((await p.post("/api/consent", { kind: "ai_processing", granted: false, version, source: "ios" })).ok()).toBeTruthy();
  expect((await ask()).status()).toBe(403);
  expect((await p.post("/api/entries", food("Toast"))).ok()).toBeTruthy(); // logging without AI still works
});

test("one person's monthly AI limit stops only that person", async ({ request }) => {
  const [max, liv] = [await person("max"), await person("liv")];
  await rows("ai_usage_logs", { method: "POST", body: JSON.stringify({ user_id: max.id, request_id: crypto.randomUUID(), feature: "photo", provider: "anthropic", model: "x", status: "success", estimated_cost_usd: 2.01, completed_at: new Date().toISOString() }) });
  const ask = (p: typeof max) => as(request, p).post("/api/ai/text", say("two eggs and toast"));
  const stopped = await ask(max);
  expect(stopped.ok()).toBeFalsy();
  const next = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() + 1, 1)).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
  const text = JSON.stringify(await stopped.json());
  expect(text).toContain(`resets on ${next} (UTC)`);
  expect(text).toContain("manual logging still work");
  expect((await ask(liv)).ok()).toBeTruthy();
  expect((await as(request, max).post("/api/entries", food("Rice"))).ok()).toBeTruthy();
});

test("Apple push: register, replace, deliver, and forget dead tokens", async ({ request }) => {
  const [kim, lee] = [await person("kim"), await person("lee")];
  const tok = () => [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("");
  const [first, second] = [tok(), tok()];
  const register = (p: typeof kim, token: string, previous?: string) => as(request, p).post("/api/push", { platform: "ios", token, environment: "sandbox", previous });
  const mine = (p: typeof kim) => rows<{ endpoint: string }>(`push_subscriptions?user_id=eq.${p.id}&select=endpoint`);
  expect((await register(kim, first)).ok()).toBeTruthy();
  await register(kim, first); // every launch
  await register(kim, second, first); // Apple issued a new token
  expect(await mine(kim)).toEqual([{ endpoint: `apns:${second}` }]);

  const sent = await (await as(request, kim).post("/api/push/test", {})).json();
  expect(sent.results[0].ok).toBe(true);
  const { pushes } = (await stack("apple-log")).body as { pushes: unknown[] };
  const got = pushes.map((p) => JSON.stringify(p)).find((p) => p.includes(second))!;
  expect(got).toContain("/profile/notifications");

  // The same phone, now signed in as someone else, stops getting the first person's reminders.
  await register(lee, second);
  expect(await mine(kim)).toEqual([]);
  await stack(`kill-token?token=${second}`);
  expect((await (await as(request, lee).post("/api/push/test", {})).json()).results[0].ok).toBe(false);
  expect(await mine(lee)).toEqual([]);
});

test("deleting an account needs the password and leaves nothing behind", async ({ request }) => {
  const dana = await person("dana");
  const p = as(request, dana);
  await p.post("/api/entries", food("Soup"));
  await p.post("/api/push", { platform: "ios", token: "ab".repeat(32), environment: "sandbox" });
  await p.post("/api/ai/text", say("two eggs"));
  expect((await p.del("/api/account", { confirm: "DELETE", password: "wrong-password" })).status()).toBe(403);
  expect((await p.del("/api/account", { confirm: "DELETE" })).status()).toBe(400);
  expect((await rows(`food_entries?user_id=eq.${dana.id}`)).length).toBeGreaterThan(0);

  expect((await p.del("/api/account", { confirm: "DELETE", password: "testpass123" })).ok()).toBeTruthy();
  for (const t of ["profiles?id", "food_entries?user_id", "push_subscriptions?user_id", "user_consents?user_id", "food_entry_photos?user_id", "ai_usage_logs?user_id"]) expect(await rows(`${t}=eq.${dana.id}`), t).toEqual([]);
  expect((await p.get("/api/me")).status()).toBe(401);
  const again = await fetch(`${STACK}/auth/v1/token?grant_type=password`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: dana.email, password: "testpass123" }) });
  expect(again.status).toBe(400);
});
