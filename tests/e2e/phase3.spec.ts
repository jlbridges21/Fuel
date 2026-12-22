import { expect, test, type Page } from "@playwright/test";

/**
 * Phase 3 (less logging work): one-tap repeats on Home, recipe import from a
 * link and restaurant mode (no AI), the offline queue, and in-app feedback with
 * the shared admin inbox. Runs on the local stack.
 */
const PASSWORD = "testpass123";
const STACK = `http://127.0.0.1:${process.env.FUEL_STACK_PORT ?? 54321}`;
const TZ = "America/Chicago";
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toLocaleDateString("en-CA", { timeZone: TZ });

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

const meal = (date: string, meal_type: string, name: string, calories: number) => ({
  client_request_id: crypto.randomUUID(),
  name,
  local_date: date,
  meal_type,
  method: "manual",
  ingredients: [{ name, quantity: 1, unit: "serving", grams: null, calories, protein_g: 20, carbs_g: 30, fat_g: 10, fiber_g: null, sugar_g: null, sat_fat_g: null, sodium_mg: null, cholesterol_mg: null, source: "user" }],
});

test.describe.configure({ mode: "serial" });

test("Home suggests a one-tap repeat for the current meal and logs it", async ({ page }) => {
  await signIn(page, "kai@fuel.test");
  await page.request.patch("/api/me", { data: { timezone: TZ } });
  // Start from an empty today (suggestions hide once the current meal is logged).
  const existing = await (await page.request.get(`/api/day?date=${day(0)}`)).json();
  for (const e of existing.entries) await page.request.delete(`/api/entries/${e.id}`);
  // The same item for every meal on 3 past days, so whatever the hour there's a "usual".
  for (const d of [day(-1), day(-2), day(-3)]) for (const m of ["breakfast", "lunch", "dinner", "snack"]) await page.request.post("/api/entries", { data: meal(d, m, `Usual ${m}`, 300) });

  const { suggestions } = await (await page.request.get("/api/suggestions")).json();
  expect(suggestions.length).toBeGreaterThan(0);
  const slot = suggestions[0].mealType;
  expect(suggestions.every((s: { mealType: string }) => s.mealType === slot)).toBe(true);
  expect(suggestions[0].label).toMatch(new RegExp(`^(Your usual ${slot}|Same as .* ${slot})$`));

  await page.goto("/");
  const quick = page.getByTestId("quick-add");
  await expect(quick).toBeVisible();
  await quick.getByRole("button", { name: /^Log Your usual/ }).click();
  await expect(page.getByText(/^Logged /)).toBeVisible();
  const today = await (await page.request.get(`/api/day?date=${day(0)}`)).json();
  expect(today.entries.some((e: { name: string }) => e.name === `Usual ${slot}`)).toBe(true);
});

test("Recipe link: reads servings and nutrition without AI, logs a portion and saves to My meals", async ({ page }) => {
  await signIn(page, "kai@fuel.test");
  await page.goto("/log/recipe");
  await page.getByLabel("Recipe link").fill(`${STACK}/fixtures/recipe.html`);
  await page.getByRole("button", { name: "Get recipe" }).click();
  const preview = page.getByTestId("recipe-preview");
  await expect(preview).toContainText("Sheet-Pan Chicken Fajitas");
  await expect(preview).toContainText("makes 4 servings");
  await expect(preview).toContainText("480");
  await page.getByRole("button", { name: "1½" }).click();
  await expect(page.getByTestId("recipe-total")).toContainText("720 cal");
  await page.getByRole("button", { name: /^Log 1½ servings/ }).click();
  await page.waitForURL(/\/meal\//);
  await expect(page.getByTestId("meal-calories")).toHaveText("720");
  const favs = await (await page.request.get("/api/favorites")).json();
  expect(favs.favorites.some((f: { name: string; kind: string }) => f.name === "Sheet-Pan Chicken Fajitas" && f.kind === "recipe")).toBe(true);
  // A page without a recipe gives a clear message.
  const bad = await page.request.post("/api/recipes/preview", { data: { url: `${STACK}/health` } });
  expect(bad.ok()).toBe(false);
});

test("Restaurants: pick a chain item from published nutrition and log it", async ({ page }) => {
  await signIn(page, "kai@fuel.test");
  await page.goto("/log/restaurants");
  const grid = page.getByTestId("chain-grid");
  await expect(grid.getByRole("button").first()).toBeVisible();
  await grid.getByRole("button").first().click();
  const items = page.getByTestId("chain-items");
  const first = items.getByRole("button").first();
  const cal = Number((await first.locator(".tabular").first().textContent())!.replace(/\D/g, ""));
  await first.click();
  await page.getByRole("button", { name: /^Log / }).click();
  await page.waitForURL(/\/meal\//);
  await expect(page.getByTestId("meal-calories")).toHaveText(cal.toLocaleString("en-US"));
});

test("Offline: food logged without a connection waits on Home and syncs when back online", async ({ page, context }) => {
  await signIn(page, "kai@fuel.test");
  const name = `Offline apple ${Date.now()}`;
  await page.goto("/log/manual");
  await context.setOffline(true);
  await page.getByLabel("Food or meal name").fill(name);
  await page.getByLabel("Calories").fill("95");
  await page.getByRole("button", { name: "Log food" }).click();
  await expect(page.getByText(/Saved offline/)).toBeVisible();
  const before = await (await page.request.get(`/api/day?date=${day(0)}`).catch(() => null))?.json().catch(() => null);
  expect(before === null || !before.entries.some((e: { name: string }) => e.name === name)).toBe(true);
  await context.setOffline(false);
  await expect(page.getByText(/Synced 1 item/)).toBeVisible({ timeout: 15_000 });
  const after = await (await page.request.get(`/api/day?date=${day(0)}`)).json();
  expect(after.entries.filter((e: { name: string }) => e.name === name)).toHaveLength(1);
});

test("Feedback reaches the shared admin inbox with an unread badge and a dot on Profile", async ({ browser }) => {
  const text = `The water card double counted my glass (${Date.now()}).`;
  const user = await browser.newPage();
  await signIn(user, "lena@fuel.test");
  await user.goto("/profile/feedback");
  await user.getByRole("radio", { name: /Something's wrong/ }).click();
  await user.getByRole("textbox", { name: "Message", exact: true }).fill(text);
  await user.getByRole("button", { name: "Send to the Point & Eat team" }).click();
  await expect(user.getByTestId("feedback-sent")).toBeVisible();
  await expect(user.getByText("Your messages")).toBeVisible();
  expect((await user.request.get("/api/admin/support")).status()).toBe(403);

  const admin = await browser.newPage();
  await signIn(admin, "admin@fuel.test");
  await admin.goto("/");
  await expect(admin.getByTestId("nav-dot")).toBeVisible();
  await admin.goto("/profile");
  await expect(admin.getByTestId("support-unread")).toHaveText(/\d+/);
  await admin.getByText("Support inbox").click();
  const inbox = admin.getByTestId("support-inbox");
  await inbox.getByText(text).click();
  await expect(admin.getByRole("link", { name: "Reply by email" })).toHaveAttribute("href", /^mailto:lena@fuel\.test/);
  await admin.getByRole("button", { name: "Resolve" }).click();
  await expect(admin.getByText("Marked resolved")).toBeVisible();
  const after = await (await admin.request.get("/api/admin/support")).json();
  expect(after.messages.find((m: { body: string }) => m.body === text).status).toBe("resolved");
});
