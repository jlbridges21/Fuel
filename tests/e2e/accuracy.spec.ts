import { expect, test, type Page } from "@playwright/test";

/**
 * Accuracy features (mock AI): confidence score, low-confidence card and range,
 * learning from repeated corrections (with undo), and workout screenshots in
 * Fuel's own Log workout flow. Runs on the local stack.
 */
const PASSWORD = "testpass123";
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
const uuid = () => crypto.randomUUID();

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
  await page.request.patch("/api/me", { data: { onboarding_completed: true } });
}

const describe = async (page: Page, text: string) => {
  const r = await page.request.post("/api/ai/text", { data: { text, client_request_id: uuid(), local_date: today() } });
  expect(r.ok()).toBeTruthy();
  return (await r.json()).entry;
};

test.describe.configure({ mode: "serial" });

test("every AI meal gets a 1–10 confidence; low scores show a range and the retake card", async ({ page }) => {
  await signIn(page, "henry@fuel.test");
  const sure = await describe(page, "grilled chicken, rice, broccoli and a Dr Pepper");
  expect(sure.ai_meta.confidence_score).toBeGreaterThanOrEqual(7);
  expect(sure.ai_meta.ai_calories).toBeGreaterThan(0);

  const unsure = await describe(page, "a mushy bowl, unclear what it is");
  expect(unsure.ai_meta.confidence_score).toBeLessThan(5);
  await page.goto(`/meal/${unsure.id}`);
  await expect(page.getByTestId("meal-confidence")).toContainText(/confidence \d\/10/);
  await expect(page.getByTestId("meal-range")).toContainText(/Likely \d/);
  await expect(page.getByTestId("low-confidence")).toBeVisible();
  await page.getByRole("button", { name: "Looks right — keep it" }).click();
  await expect(page.getByTestId("low-confidence")).toHaveCount(0);
  await expect(page.getByTestId("meal-range")).toHaveCount(0);
});

test("repeated corrections adjust the next similar meal, and the adjustment can be undone", async ({ page }) => {
  await signIn(page, "henry@fuel.test");
  // Two corrections of the same meal, both upward, mark a pattern.
  for (let i = 0; i < 2; i++) {
    const e = await describe(page, "grilled chicken, rice, broccoli and a Dr Pepper");
    const r = await page.request.post(`/api/entries/${e.id}/fix`, { data: { text: "This meal was 1000 calories total", version: e.version } });
    expect(r.ok()).toBeTruthy();
  }
  const next = await describe(page, "grilled chicken, rice, broccoli and a Dr Pepper");
  expect(next.ai_meta.personal_adjustment?.factor).toBeGreaterThan(1.1);
  await page.goto(`/meal/${next.id}`);
  await expect(page.getByTestId("personal-adjustment")).toContainText("for your past corrections");
  const before = Number((await page.getByTestId("meal-calories").textContent())!.replace(/\D/g, ""));
  await page.getByTestId("personal-adjustment").getByRole("button", { name: "Undo" }).click();
  await expect(page.getByTestId("personal-adjustment")).toHaveCount(0);
  const after = Number((await page.getByTestId("meal-calories").textContent())!.replace(/\D/g, ""));
  expect(after).toBeLessThan(before);

  // Turning learning off stops adjustments.
  await page.request.patch("/api/me", { data: { preferences: { learnFromCorrections: false } } });
  const off = await describe(page, "grilled chicken, rice, broccoli and a Dr Pepper");
  expect(off.ai_meta.personal_adjustment ?? null).toBeNull();
  await page.request.patch("/api/me", { data: { preferences: { learnFromCorrections: true } } });
});

test("workout screenshots work in Fuel's Log workout for regular users", async ({ page }) => {
  await signIn(page, "henry@fuel.test");
  const tiny = Buffer.from(new Uint8Array(200).fill(65)).toString("base64");
  const res = await page.request.post("/api/exercise/screenshot", { data: { images: [{ base64: tiny, mediaType: "image/jpeg" }] } });
  expect(res.ok()).toBeTruthy();
  const { extracted } = await res.json();
  expect(extracted.is_workout).toBe(true);
  expect(extracted.moving_s).toBe(48 * 60 + 12);
  // The Fuel Run endpoint stays closed to regular users.
  expect((await page.request.post("/api/run/screenshot", { data: { images: [{ base64: tiny, mediaType: "image/jpeg" }] } })).status()).toBe(404);
});
