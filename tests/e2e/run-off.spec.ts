import { expect, test, type Page } from "@playwright/test";

/**
 * Fuel Run is switched off for everyone, administrators included. Fuel's own
 * Log workout (with screenshot upload) keeps working.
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
    await page.getByRole("button", { name: "Create account" }).click();
    await page.waitForURL((u) => !u.pathname.startsWith("/signup"));
  }
  const skip = page.getByRole("button", { name: "Skip" });
  if (await skip.isVisible({ timeout: 3000 }).catch(() => false)) {
    await skip.click();
    await page.getByRole("button", { name: "Start using Fuel" }).click();
    await page.waitForURL((u) => !u.pathname.startsWith("/onboarding"));
  }
}

test("an admin can't see or open Fuel Run, but can still upload a workout screenshot", async ({ page }) => {
  await signIn(page, "runner2@fuel.test"); // a super_admin account
  await page.goto("/");
  await expect(page.getByRole("button", { name: /Fuel$/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /switch app/i })).toHaveCount(0);

  // Even a remembered Fuel Run session lands back in Fuel.
  await page.evaluate(() => localStorage.setItem("fuel-exp", "run"));
  await page.goto("/run");
  await expect(page).toHaveURL((u) => u.pathname === "/");
  await page.goto("/run/plan");
  await expect(page).toHaveURL((u) => u.pathname === "/");

  for (const url of ["/api/run/summary", "/api/run/profile", "/api/admin/run"]) expect((await page.request.get(url)).status(), url).toBe(404);

  await page.goto("/admin");
  await expect(page.getByRole("radio", { name: "Overview" }).or(page.getByText("Overview").first())).toBeVisible();
  await expect(page.getByText("Fuel Run", { exact: true })).toHaveCount(0);

  const tiny = Buffer.from(new Uint8Array(200).fill(65)).toString("base64");
  const res = await page.request.post("/api/exercise/screenshot", { data: { images: [{ base64: tiny, mediaType: "image/jpeg" }] } });
  expect(res.ok()).toBeTruthy();
  expect((await res.json()).extracted.is_workout).toBe(true);
});
