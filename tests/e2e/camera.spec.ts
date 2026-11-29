import { expect, test, type Page } from "@playwright/test";

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("testpass123");
  await page.getByRole("button", { name: "Sign in" }).click();
  const bad = page.getByText("Incorrect email or password.");
  await Promise.race([page.waitForURL((u) => !u.pathname.startsWith("/login")), bad.waitFor()]);
  if (await bad.isVisible().catch(() => false)) {
    await page.goto("/signup");
    await page.getByLabel("First name").fill(email.split("@")[0]);
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill("testpass123");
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

const liveVideo = (page: Page) =>
  expect
    .poll(() => page.evaluate(() => [...document.querySelectorAll("video")].some((v) => v.videoWidth > 0 && !v.paused)), { timeout: 10_000 })
    .toBe(true);

test("the camera is requested once and reused across camera screens (no repeated iOS prompts)", async ({ page }) => {
  await page.addInitScript(() => {
    const md = navigator.mediaDevices;
    const orig = md.getUserMedia.bind(md);
    (window as unknown as { __gum: number }).__gum = 0;
    md.getUserMedia = (c) => {
      (window as unknown as { __gum: number }).__gum++;
      return orig(c);
    };
  });
  await signIn(page, "carol@fuel.test");
  const go = async (path: string) => {
    await page.evaluate((p) => (window as unknown as { next: { router: { push: (p: string) => void } } }).next.router.push(p), path);
    await page.waitForURL((u) => u.pathname === path);
  };
  const calls = () => page.evaluate(() => (window as unknown as { __gum: number }).__gum);

  await go("/log/scan");
  await liveVideo(page);
  await go("/");
  // Leaving the screen pauses the camera (capture off) instead of stopping it.
  await expect.poll(() => page.evaluate(() => (window as unknown as { __gum: number }).__gum)).toBe(1);
  await go("/log/label");
  await liveVideo(page);
  await go("/");
  await go("/log/barcode");
  await liveVideo(page);
  await go("/");
  await go("/log/scan");
  await liveVideo(page);
  expect(await calls()).toBe(1);
});
