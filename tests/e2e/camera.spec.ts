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

const liveVideo = (page: Page) =>
  expect
    .poll(() => page.evaluate(() => [...document.querySelectorAll("video")].some((v) => v.videoWidth > 0 && !v.paused)), { timeout: 10_000 })
    .toBe(true);

test("the camera turns fully off as soon as a camera screen closes", async ({ page }) => {
  await page.addInitScript(() => {
    const md = navigator.mediaDevices;
    const orig = md.getUserMedia.bind(md);
    const w = window as unknown as { __tracks: MediaStreamTrack[] };
    w.__tracks = [];
    md.getUserMedia = async (c) => {
      const s = await orig(c);
      w.__tracks.push(...s.getTracks());
      return s;
    };
  });
  await signIn(page, "carol@fuel.test");
  const go = async (path: string) => {
    await page.evaluate((p) => (window as unknown as { next: { router: { push: (p: string) => void } } }).next.router.push(p), path);
    await page.waitForURL((u) => u.pathname === path);
  };
  const liveTracks = () => page.evaluate(() => (window as unknown as { __tracks: MediaStreamTrack[] }).__tracks.filter((t) => t.readyState === "live").length);

  for (const path of ["/log/scan", "/log/label", "/log/barcode"]) {
    await go(path);
    await liveVideo(page);
    expect(await liveTracks()).toBe(1);
    await go("/");
    await expect.poll(liveTracks).toBe(0);
  }

  // Taking a photo closes the camera too.
  await go("/log/scan");
  await liveVideo(page);
  await page.getByRole("button", { name: "Take photo" }).click();
  await expect(page.getByAltText("Meal photo 1")).toBeVisible();
  await expect.poll(liveTracks).toBe(0);
});
