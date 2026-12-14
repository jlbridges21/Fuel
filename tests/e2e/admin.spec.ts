import { randomBytes } from "crypto";
import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

/**
 * admin.pointandeat.com on the local stack (http://admin.localhost:3100):
 * role enforcement in pages and APIs, every sidebar page renders without
 * console errors, flow builder publish + dry run, and graceful "not
 * configured" states when Resend has no key.
 */
const ADMIN = `http://admin.localhost:${process.env.E2E_PORT ?? 3100}`;
const APP = `http://localhost:${process.env.E2E_PORT ?? 3100}`;
const PASSWORD = "testpass123";

function env() {
  const out: Record<string, string> = {};
  for (const line of fs.readFileSync(path.join(__dirname, "../../.env.e2e"), "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) out[m[1]] = m[2];
  }
  return out;
}
const E = env();
const SUPA = E.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE = E.SUPABASE_SECRET_KEY || E.SUPABASE_SERVICE_ROLE_KEY;
const ANON = E.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || E.NEXT_PUBLIC_SUPABASE_ANON_KEY;

async function createAccount(role: "user" | "staff" | "super_admin") {
  const email = `${role.replace("_", "")}-${randomBytes(4).toString("hex")}@admin-e2e.test`;
  const res = await fetch(`${SUPA}/auth/v1/signup`, { method: "POST", headers: { apikey: ANON, "Content-Type": "application/json" }, body: JSON.stringify({ email, password: PASSWORD }) });
  const j = await res.json();
  const id = j?.user?.id ?? j?.id;
  await fetch(`${SUPA}/rest/v1/profiles?id=eq.${id}`, {
    method: "PATCH",
    headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, "Content-Type": "application/json" },
    body: JSON.stringify({ role, onboarding_completed: true }),
  });
  return { email, id: id as string };
}

async function signInAdmin(page: Page, email: string) {
  await page.goto(`${ADMIN}/login`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
}

function collectErrors(page: Page) {
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error" && !/Failed to load resource|favicon|hydrat.*warning/i.test(m.text())) errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(e.message));
  return errors;
}

test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false });

let owner: { email: string; id: string };
let staff: { email: string; id: string };
let member: { email: string; id: string };

test.beforeAll(async () => {
  owner = await createAccount("super_admin");
  staff = await createAccount("staff");
  member = await createAccount("user");
});

test("signed-out visitors are sent to the admin sign-in", async ({ page }) => {
  await page.goto(`${ADMIN}/users`);
  await expect(page).toHaveURL(/\/login\?next=%2Fusers/);
  await expect(page.getByRole("heading", { name: "Sign in to the admin" })).toBeVisible();
  const robots = await page.request.get(`${ADMIN}/robots.txt`);
  expect(await robots.text()).toContain("Disallow: /");
});

test("a regular account gets a 403 page and 403 from admin APIs", async ({ page }) => {
  await signInAdmin(page, member.email);
  await expect(page.getByRole("heading", { name: /403/ })).toBeVisible();
  expect((await page.request.get(`${ADMIN}/api/ops/users`)).status()).toBe(403);
  expect((await page.request.get(`${ADMIN}/api/ops/settings/integrations`)).status()).toBe(403);
});

test("/ops on the app host redirects to the admin host", async ({ page }) => {
  const res = await page.request.get(`${APP}/ops/users`, { maxRedirects: 0 });
  expect(res.status()).toBe(307);
  expect(res.headers().location).toBe(`${ADMIN}/users`);
});

test("owner: every sidebar page renders without console errors", async ({ page }) => {
  const errors = collectErrors(page);
  await signInAdmin(page, owner.email);
  const paths = ["/", "/funnel", "/retention", "/revenue", "/unit-economics", "/attribution", "/users", "/segments", "/billing", "/support", "/automations", "/templates", "/broadcasts", "/messages", "/reports", "/spend", "/settings", "/settings/integrations", "/settings/defaults", "/settings/team", "/settings/audit", "/settings/notifications"];
  for (const p of paths) {
    await page.goto(`${ADMIN}${p}`);
    await page.waitForLoadState("networkidle");
    await expect(page.locator("main h1").first(), `heading on ${p}`).toBeVisible();
    await expect(page.getByText("Owners only"), `owner sees ${p}`).toHaveCount(0);
  }
  expect(errors, errors.join("\n")).toEqual([]);
});

test("owner: user 360 opens from search and shows no health data", async ({ page }) => {
  await signInAdmin(page, owner.email);
  await page.goto(`${ADMIN}/users/${member.id}`);
  await page.waitForLoadState("networkidle");
  await expect(page.getByText(member.email).first()).toBeVisible();
  // Visible content only (the document head carries the app's own description).
  for (const tab of ["Timeline", "Billing", "Messages", "Automations", "Support", "AI usage"]) {
    await page.getByRole("tab", { name: tab }).click();
    await page.waitForLoadState("networkidle");
    expect(await page.locator("main").innerText(), `tab ${tab}`).not.toMatch(/\bcalories\b|protein|carbs|\bkcal\b|weight_kg|body fat/i);
  }
});

test("staff: read access, owner-only pages and APIs are refused", async ({ page }) => {
  await signInAdmin(page, staff.email);
  await page.goto(`${ADMIN}/users`);
  await expect(page.locator("main h1").first()).toBeVisible();
  for (const p of ["/automations", "/settings/integrations", "/settings/team", "/broadcasts"]) {
    await page.goto(`${ADMIN}${p}`);
    await expect(page.getByText("Owners only"), `staff blocked on ${p}`).toBeVisible();
  }
  // Owner-only APIs refuse staff.
  expect((await page.request.get(`${ADMIN}/api/ops/settings/integrations`)).status()).toBe(403);
  expect((await page.request.get(`${ADMIN}/api/ops/audit`)).status()).toBe(403);
  expect((await page.request.get(`${ADMIN}/api/ops/users?format=csv`)).status()).toBe(403);
  expect((await page.request.put(`${ADMIN}/api/ops/settings`, { data: {} })).status()).toBe(403);
  // Staff can manage their own notifications; default is monthly only.
  const me = await (await page.request.get(`${ADMIN}/api/ops/me/notifications`)).json();
  expect(me.settings.digest_frequency).toBe("monthly");
  expect(Object.values(me.settings.alerts).every((v) => v === false)).toBe(true);
});

test("owner: changing a setting is written to the audit log", async ({ page }) => {
  await signInAdmin(page, owner.email);
  const before = await (await page.request.get(`${ADMIN}/api/ops/settings`)).json();
  const next = { ...before.settings, conversionWindowDays: before.settings.conversionWindowDays === 7 ? 8 : 7 };
  expect((await page.request.put(`${ADMIN}/api/ops/settings`, { data: next })).ok()).toBe(true);
  const log = await (await page.request.get(`${ADMIN}/api/ops/audit?action=settings.update`)).json();
  expect(log.rows[0]).toMatchObject({ action: "settings.update", actor_email: owner.email, actor_role: "owner" });
});

test("owner: template test send without Resend shows Not configured", async ({ page }) => {
  await signInAdmin(page, owner.email);
  await page.goto(`${ADMIN}/messages`);
  await expect(page.getByText(/Not configured/).first()).toBeVisible();
  const templates = await (await page.request.get(`${ADMIN}/api/ops/templates`)).json();
  const id = (templates.templates ?? templates.rows ?? templates)[0]?.id;
  expect(id).toBeTruthy();
  const res = await page.request.post(`${ADMIN}/api/ops/templates/test-send`, { data: { template_id: id } });
  expect(res.ok()).toBe(false);
  expect((await res.json()).code).toBe("not_configured");
});

test("owner: flow builder renders the seeded flow, publishes a copy and dry-runs it", async ({ page }) => {
  await signInAdmin(page, owner.email);
  const list = await (await page.request.get(`${ADMIN}/api/ops/automations?range=30`)).json();
  const nurture = list.flows.find((f: { name: string }) => f.name === "Trial nurture");
  expect(nurture.status).toBe("paused");
  // Every seeded flow ships paused.
  expect(list.flows.every((f: { status: string }) => f.status !== "active")).toBe(true);

  await page.goto(`${ADMIN}/automations/${nurture.id}`);
  await expect(page.getByRole("heading", { name: "Trial nurture" })).toBeVisible();
  await expect.poll(async () => page.locator(".react-flow__node").count()).toBeGreaterThan(5);
  const canvas = await page.locator(".react-flow").boundingBox();
  expect(canvas?.height ?? 0).toBeGreaterThan(300);

  // Duplicate → publish (validated) → dry run for a brand-new trial user (0 scans).
  const dup = await (await page.request.post(`${ADMIN}/api/ops/automations/${nurture.id}/duplicate`)).json();
  const copyId = dup.flow?.id ?? dup.id;
  expect(copyId).toBeTruthy();
  const pub = await page.request.post(`${ADMIN}/api/ops/automations/${copyId}/publish`);
  expect(pub.ok(), await pub.text()).toBe(true);
  const dry = await (await page.request.post(`${ADMIN}/api/ops/automations/${copyId}/dry-run`, { data: { user_id: member.id } })).json();
  const steps = (dry.steps as Array<Record<string, unknown>>).map((s) => JSON.stringify(s)).join(" ");
  expect(steps).toMatch(/first scan/i);
  expect(steps).not.toMatch(/on a roll/i);
});
