import { createECDH, randomBytes } from "crypto";
import { expect, test, type Page } from "@playwright/test";

/**
 * Open sign-up with a free trial, the early-access list from the marketing
 * site (with an admin push notification), and admin plan changes.
 * Runs on the local stack.
 */
const PASSWORD = "testpass123";

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  const bad = page.getByText("Incorrect email or password.");
  await Promise.race([page.waitForURL((u) => !u.pathname.startsWith("/login")), bad.waitFor()]);
  if (await bad.isVisible().catch(() => false)) {
    await page.goto("/signup");
    await page.getByLabel("First name").fill(email.split("@")[0]);
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByTestId("signup-agree").check();
    await page.getByRole("button", { name: "Create free account" }).click();
    await page.waitForURL((u) => !u.pathname.startsWith("/signup"));
  }
  const skip = page.getByRole("button", { name: "Skip" });
  if (await skip.waitFor({ timeout: 5000 }).then(() => true, () => false)) {
    await skip.click();
    await page.getByRole("button", { name: "Start using Point & Eat" }).click();
    await page.waitForURL((u) => !u.pathname.startsWith("/onboarding"));
  }
}

test.describe.configure({ mode: "serial" });

test("anyone can sign up: the account starts on a 50-scan free trial", async ({ page }) => {
  const email = `open-${randomBytes(4).toString("hex")}@example.test`;
  await page.goto("/signup");
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("heading", { name: "Start your free trial" })).toBeVisible();
  await page.getByLabel("First name").fill("Olive");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  // The 18+ / terms confirmation is required.
  await page.getByRole("button", { name: "Create free account" }).click();
  await expect(page.locator("p[role=alert]")).toContainText("18 or older");
  await page.getByTestId("signup-agree").check();
  await page.getByRole("button", { name: "Create free account" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/signup"));
  const me = await (await page.request.get("/api/me")).json();
  expect(me.plan).toMatchObject({ plan: "trial", limit: 50, used: 0, remaining: 50 });
  await page.request.patch("/api/me", { data: { onboarding_completed: true } });
  await page.goto("/profile");
  await expect(page.getByTestId("plan-chip")).toHaveText("Free trial · 50 of 50 scans left");
});

test("early-access request is saved, notifies admins by push, and shows in Administration", async ({ page, browser }) => {
  // The admin has a device subscribed to notifications. Its push service is
  // unreachable on purpose, so each delivery attempt is recorded as an error.
  await signIn(page, "admin@fuel.test");
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const endpoint = `https://127.0.0.1:9/push/${randomBytes(6).toString("hex")}`;
  expect((await page.request.post("/api/push", { data: { endpoint, keys: { p256dh: ecdh.getPublicKey().toString("base64url"), auth: randomBytes(16).toString("base64url") } } })).ok()).toBeTruthy();
  const pushErrors = async () => ((await (await page.request.get("/api/admin/errors?category=notification")).json()).errors as Array<{ message: string }>).filter((e) => e.message === "Push delivery failed").length;
  const before = await pushErrors();

  // A visitor fills in the form on the marketing site (no account, separate browser context).
  const visitor = await browser.newContext();
  const v = await visitor.newPage();
  const email = `wait-${randomBytes(4).toString("hex")}@example.test`;
  const res = await v.request.post("/api/early-access", {
    data: { first_name: "Riley", email, age_range: "25-34", goal: "lose", platform: "iphone", tracking_now: "tried_quit", heard_from: "Instagram", wish: "Restaurant meals", marketing_opt_in: true, age_confirmed: true },
  });
  expect(res.status()).toBe(200);
  // Missing the 18+ confirmation is rejected.
  expect((await v.request.post("/api/early-access", { data: { first_name: "Kid", email: "kid@example.test", age_range: "18-24", goal: "lose", platform: "iphone" } })).status()).toBe(400);
  await visitor.close();

  // The app tried to push to the admin's device.
  await expect.poll(pushErrors, { timeout: 15_000 }).toBeGreaterThan(before);

  await page.goto("/admin?tab=early-access");
  const row = page.getByTestId("early-access-row").filter({ hasText: email });
  await expect(row).toBeVisible();
  await expect(row).toContainText("Lose weight");
  await expect(row).toContainText("25-34");
  await row.getByRole("combobox").selectOption("contacted");
  await expect.poll(async () => (await (await page.request.get("/api/admin/early-access")).json()).requests.find((r: { email: string }) => r.email === email)?.status).toBe("contacted");
  await page.request.delete("/api/push", { data: { endpoint } });
});

test("admin promotes a trial user to a paid plan; users can't change their own plan", async ({ page, browser }) => {
  const userCtx = await browser.newContext();
  const user = await userCtx.newPage();
  const email = `promo-${randomBytes(4).toString("hex")}@example.test`;
  await user.goto("/signup");
  await user.waitForLoadState("networkidle");
  await user.getByLabel("First name").fill("Pat");
  await user.getByLabel("Email").fill(email);
  await user.getByLabel("Password").fill(PASSWORD);
  await user.getByTestId("signup-agree").check();
  await user.getByRole("button", { name: "Create free account" }).click();
  await user.waitForURL((u) => !u.pathname.startsWith("/signup"));
  // The protected column can't be changed through the user's own API.
  await user.request.patch("/api/me", { data: { plan: "annual" } });
  expect((await (await user.request.get("/api/me")).json()).plan.plan).toBe("trial");

  await signIn(page, "admin@fuel.test");
  await page.goto("/admin?tab=users");
  const row = page.getByTestId("admin-user-row").filter({ hasText: email });
  await expect(row).toContainText("0 scans used of 50");
  await row.getByRole("combobox", { name: `Plan for ${email}` }).selectOption("annual");
  await expect(page.getByText(`${email} is now on Annual`)).toBeVisible();
  await expect.poll(async () => (await (await user.request.get("/api/me")).json()).plan).toMatchObject({ plan: "annual", remaining: null });
  await userCtx.close();

  // The Reminders tab explains the scheduler state.
  await page.goto("/admin?tab=reminders");
  await expect(page.getByText(/Reminders (are running|aren't going out)/)).toBeVisible();
});
