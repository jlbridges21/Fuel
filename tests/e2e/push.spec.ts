import { createECDH, randomBytes } from "crypto";
import { expect, test, type Page } from "@playwright/test";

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

test("settings switches keep the knob inside the track", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, "alice@fuel.test");
  await page.goto("/profile/preferences");
  const sw = page.getByRole("switch").first();
  await expect(sw).toBeVisible();
  for (let i = 0; i < 2; i++) {
    const track = (await sw.boundingBox())!;
    const knob = (await sw.locator("span").boundingBox())!;
    expect(knob.x).toBeGreaterThanOrEqual(track.x);
    expect(knob.x + knob.width).toBeLessThanOrEqual(track.x + track.width + 0.5);
    await sw.click();
    await page.waitForTimeout(250);
  }
  await page.screenshot({ path: "test-results/screens/switches.png" });
});

test("reminders page: test notification button reports per-device results", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, "alice@fuel.test");
  // A well-formed subscription whose push service is unreachable.
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const endpoint = `https://127.0.0.1:9/push/${randomBytes(6).toString("hex")}`;
  const res = await page.request.post("/api/push", { data: { endpoint, keys: { p256dh: ecdh.getPublicKey().toString("base64url"), auth: randomBytes(16).toString("base64url") } } });
  expect(res.ok()).toBeTruthy();

  // Headless Chromium always reports "denied"; emulate a phone that has allowed notifications.
  await page.addInitScript(() => Object.defineProperty(Notification, "permission", { get: () => "granted" }));
  await page.goto("/profile/notifications");
  const btn = page.getByTestId("test-push");
  await expect(btn).toBeVisible();
  await btn.click();
  const results = page.getByTestId("test-push-results");
  await expect(results).toContainText("Couldn't reach the push service");
  await page.screenshot({ path: "test-results/screens/reminders-test.png" });

  // The rows must fit an iPhone-width screen.
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await page.request.delete("/api/push", { data: { endpoint } });
});
