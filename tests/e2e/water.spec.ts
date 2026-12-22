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

const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });

test("water +/− update the card instantly, even on a slow network, and persist", async ({ page }) => {
  await signIn(page, "bob@fuel.test");
  // Start from no water today.
  const day = await (await page.request.get(`/api/day?date=${today()}`)).json();
  for (const w of day.water) await page.request.delete(`/api/water/${w.id}`);
  await page.goto("/");
  const card = page.getByRole("button", { name: "Water details" });
  await expect(card).toContainText("0 fl oz");

  // Every water request takes 2 s; the card must not wait for it.
  await page.route("**/api/water**", async (route) => {
    await new Promise((r) => setTimeout(r, 2000));
    await route.continue();
  });
  const plus = page.getByRole("button", { name: /Add 8 fl oz water/ });
  await plus.click();
  await expect(card).toContainText("8 fl oz", { timeout: 250 });
  await plus.click();
  await plus.click();
  await expect(card).toContainText("24 fl oz", { timeout: 250 });
  // "−" works immediately, even on a glass that's still saving.
  const removed = page.waitForResponse((r) => r.request().method() === "DELETE" && r.url().includes("/api/water/"), { timeout: 20_000 });
  await page.getByRole("button", { name: "Remove last water entry" }).click();
  await expect(card).toContainText("16 fl oz", { timeout: 250 });

  // After the slow requests finish, the server agrees.
  await removed;
  await expect.poll(async () => (await (await page.request.get(`/api/day?date=${today()}`)).json()).water.length, { timeout: 15_000 }).toBe(2);
  await page.unroute("**/api/water**");
  await page.reload();
  await expect(card).toContainText("16 fl oz");

  // A failed save rolls back with an error.
  await page.route("**/api/water", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    await new Promise((r) => setTimeout(r, 1000));
    await route.fulfill({ status: 500, json: { error: "Server error" } });
  });
  await plus.click();
  await expect(card).toContainText("24 fl oz", { timeout: 250 });
  await expect(card).toContainText("16 fl oz");
});
