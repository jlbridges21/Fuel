import { expect, test, type Page } from "@playwright/test";

const SHOTS = "test-results/screens";
const PASSWORD = "testpass123";

async function signUpOrIn(page: Page, email: string, name: string) {
  // Sign in if the account exists; otherwise create it (sign-ups are rate limited).
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  const bad = page.getByText("Incorrect email or password.");
  await Promise.race([page.waitForURL((u) => !u.pathname.startsWith("/login")), bad.waitFor()]);
  if (!(await bad.isVisible().catch(() => false))) return;
  await page.goto("/signup");
  await page.getByLabel("First name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByTestId("signup-agree").check();
  await page.getByRole("button", { name: "Create free account" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/signup"));
}

async function completeOnboarding(page: Page) {
  await page.waitForURL(/onboarding|\/$/);
  if (!page.url().includes("onboarding")) return;
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: /Lose weight/ }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Date of birth").fill("1990-05-20");
  await page.getByRole("radio", { name: "Male", exact: true }).click();
  await page.getByLabel("Feet").fill("5");
  await page.getByLabel("Inches").fill("10");
  await page.getByLabel(/Current weight/).fill("180");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: /Moderately active/ }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel(/Target weight/).fill("170");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("Your daily plan")).toBeVisible();
  await expect(page.getByLabel("Daily calories")).not.toHaveValue("");
  await page.screenshot({ path: `${SHOTS}/onboarding-plan.png` });
  await page.getByRole("button", { name: "Start using Point & Eat" }).click();
  await page.waitForURL((u) => u.pathname === "/");
}

test.describe.serial("Point & Eat core workflows", () => {
  let mealId = "";

  test("sign up, onboarding and dashboard", async ({ page }) => {
    await signUpOrIn(page, "alice@fuel.test", "Alice");
    await completeOnboarding(page);
    await expect(page.getByText("Calories remaining")).toBeVisible();
    await expect(page.getByText("Protein").first()).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/home-empty.png`, fullPage: true });
  });

  test("manual food entry updates the dashboard", async ({ page }) => {
    await signUpOrIn(page, "alice@fuel.test", "Alice");
    await page.goto("/log/manual");
    await page.getByLabel("Food or meal name").fill("Greek yogurt");
    await page.getByLabel("Calories").fill("150");
    await page.getByLabel("Protein (g)").fill("15");
    await page.getByLabel("Carbs (g)").fill("8");
    await page.getByLabel("Fat (g)").fill("4");
    await page.getByRole("button", { name: "Log food" }).click();
    await page.waitForURL(/\/meal\//);
    await expect(page.getByTestId("meal-calories")).toHaveText("150");
    await page.getByRole("button", { name: "Done" }).click();
    await expect(page.getByTestId("feed-entry").filter({ hasText: "Greek yogurt" })).toBeVisible();
    await expect(page.getByText("150 of")).toBeVisible();
  });

  test("photo scan with AI auto-logs, portion and Fix Results", async ({ page }) => {
    await signUpOrIn(page, "alice@fuel.test", "Alice");
    await page.goto("/log/scan");
    await page.waitForFunction(() => (document.querySelector("video")?.videoWidth ?? 0) > 0);
    await page.getByRole("button", { name: "Take photo" }).click();
    await expect(page.getByText("Review photo")).toBeVisible();
    await page.getByRole("button", { name: "Analyze meal" }).click();
    await page.waitForURL(/\/meal\/.*new=1/, { timeout: 30_000 });
    mealId = page.url().split("/meal/")[1].split("?")[0];
    await expect(page.getByText("Grilled Chicken & Rice")).toBeVisible();
    await expect(page.getByTestId("meal-calories")).toHaveText("725");
    await page.screenshot({ path: `${SHOTS}/meal-detail.png`, fullPage: true });

    // Portion ½ is pure math (no AI)
    await page.getByRole("button", { name: "½ serving", exact: true }).click();
    await expect(page.getByTestId("meal-calories")).toHaveText("363");
    await page.waitForTimeout(800);
    await page.getByRole("button", { name: "1 serving", exact: true }).click();
    await expect(page.getByTestId("meal-calories")).toHaveText("725");
    await page.waitForTimeout(800);

    // Fix Results via natural language
    await page.getByRole("button", { name: "Fix Results" }).click();
    await page.getByLabel("Correction").fill("That's actually Diet Dr Pepper");
    await page.getByRole("button", { name: "Update meal" }).click();
    await expect(page.getByTestId("meal-calories")).toHaveText("575");
    await expect(page.getByText("Diet Dr Pepper").first()).toBeVisible();
    // Undo restores the previous version
    await page.getByRole("button", { name: "Undo fix" }).click();
    await expect(page.getByTestId("meal-calories")).toHaveText("725");

    // Deterministic portion correction ("I only ate half") — no AI request needed
    await page.getByRole("button", { name: "Fix Results" }).click();
    await page.getByLabel("Correction").fill("I only ate half");
    await page.getByRole("button", { name: "Update meal" }).click();
    await expect(page.getByTestId("meal-calories")).toHaveText("363");
    await page.getByRole("button", { name: "Undo fix" }).click();
    await expect(page.getByTestId("meal-calories")).toHaveText("725");

    // Stated whole-meal calories are hit exactly, macros scale with them (no AI request)
    await page.getByRole("button", { name: "Fix Results" }).click();
    await page.getByLabel("Correction").fill("This meal was 700 calories total");
    await page.getByRole("button", { name: "Update meal" }).click();
    await expect(page.getByTestId("meal-calories")).toHaveText("700");
    await expect(page.getByText(/725 → 700 cal/).first()).toBeVisible();
    await page.getByRole("button", { name: "Undo fix" }).click();
    await expect(page.getByTestId("meal-calories")).toHaveText("725");

    // A scanned product's nutrition replaces the AI's numbers for that item
    const cur = await (await page.request.get(`/api/entries/${mealId}`)).json();
    const res = await page.request.post(`/api/entries/${mealId}/fix`, {
      data: {
        text: "Add this tortilla",
        version: cur.entry.version,
        product: { id: "0000000000001", name: "Low Carb Tortilla", brand: "Test Co", per100g: { calories: 160, protein_g: 10, carbs_g: 40, fat_g: 6 }, serving: { quantity: 1, unit: "serving", grams: 45, text: "1 tortilla (45g)" } },
      },
    });
    expect(res.ok()).toBeTruthy();
    const fixed = (await res.json()).entry;
    const tortilla = fixed.ingredients.find((i: { name: string }) => i.name.startsWith("Low Carb Tortilla"));
    expect(tortilla.source).toBe("product_db");
    expect(tortilla.calories).toBeCloseTo(80, 0); // 50 g × 160 kcal/100 g, not the AI's 999
    await page.reload();
    await page.getByRole("button", { name: "Undo fix" }).click();
    await expect(page.getByTestId("meal-calories")).toHaveText("725");
  });

  test("duplicate submission does not create a second meal", async ({ page }) => {
    await signUpOrIn(page, "alice@fuel.test", "Alice");
    const rid = crypto.randomUUID();
    const body = { client_request_id: rid, name: "Banana", local_date: new Date().toLocaleDateString("en-CA"), method: "manual", ingredients: [{ name: "Banana", quantity: 1, unit: "piece", grams: 118, calories: 105, protein_g: 1.3, carbs_g: 27, fat_g: 0.4, fiber_g: 3.1, sugar_g: 14, sat_fat_g: 0.1, sodium_mg: 1, cholesterol_mg: 0, source: "user" }] };
    const a = await page.request.post("/api/entries", { data: body });
    const b = await page.request.post("/api/entries", { data: body });
    expect(a.ok()).toBeTruthy();
    expect((await b.json()).duplicate).toBe(true);
    expect((await a.json()).entry.id).toBe((await b.json()).entry.id);
  });

  test("favorites: save and repeat with no AI", async ({ page }) => {
    await signUpOrIn(page, "alice@fuel.test", "Alice");
    await page.goto(`/meal/${mealId}`);
    await page.getByRole("button", { name: "More actions" }).click();
    await page.getByRole("button", { name: "Save to favorites" }).click();
    await expect(page.getByText("Saved to favorites")).toBeVisible();
    await page.goto("/log/favorites");
    // Logging stays on the page so several items can be added in a row
    await page.getByRole("button", { name: /Quick log Grilled Chicken/ }).click();
    await expect(page.getByText("Logged Grilled Chicken & Rice")).toBeVisible();
    await page.getByRole("link", { name: /Done · 1 logged/ }).click();
    await page.waitForURL((u) => u.pathname === "/");
    await expect(page.getByTestId("feed-entry").filter({ hasText: "Grilled Chicken & Rice" })).toHaveCount(2);
  });

  test("my meals: build a meal from saved foods and log it in one tap", async ({ page }) => {
    await signUpOrIn(page, "alice@fuel.test", "Alice");
    for (const [name, cal] of [["Whey protein", 120], ["2% milk", 120], ["Frozen cherries", 70]] as const) {
      const r = await page.request.post("/api/favorites", { data: { name, kind: "food", ingredients: [{ name, quantity: 1, unit: "serving", grams: null, calories: cal, protein_g: 10, carbs_g: 5, fat_g: 2, fiber_g: null, sugar_g: null, sat_fat_g: null, sodium_mg: null, cholesterol_mg: null, source: "user" }] } });
      expect(r.ok()).toBeTruthy();
    }
    await page.goto("/log/favorites?tab=meals");
    await page.getByRole("button", { name: "Create meal" }).click();
    await page.getByLabel("Meal name").fill("Cherry medley protein shake");
    await page.getByRole("button", { name: "Add Whey protein to meal" }).click();
    await page.getByRole("button", { name: "Add 2% milk to meal" }).click();
    await page.getByRole("button", { name: "Add Frozen cherries to meal" }).click();
    await expect(page.getByTestId("builder-total")).toContainText("310 cal");
    await page.getByRole("button", { name: "Save meal" }).click();
    await expect(page.getByText(/3 items · 310 cal/)).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/my-meals.png`, fullPage: true });
    await page.getByRole("button", { name: "Quick log Cherry medley protein shake" }).click();
    await expect(page.getByText("Logged Cherry medley protein shake")).toBeVisible();
    await page.goto("/");
    await expect(page.getByTestId("feed-entry").filter({ hasText: "Cherry medley protein shake" })).toHaveCount(1);
  });

  test("water, previous day, weight, progress", async ({ page }) => {
    await signUpOrIn(page, "alice@fuel.test", "Alice");
    await page.goto("/");
    await page.getByRole("button", { name: /Add 8 fl oz water/ }).click();
    await expect(page.getByText(/^8 fl oz of/)).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/home-logged.png`, fullPage: true });

    await page.getByRole("button", { name: "Previous week" }).click();
    await expect(page.getByText(/Back to today/)).toBeVisible();
    await expect(page.getByText("Nothing logged yet")).toBeVisible();
    await page.getByText(/Back to today/).click();

    await page.goto("/progress");
    await expect(page.getByText(/Daily calories/)).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/progress.png`, fullPage: true });
    await page.getByRole("radio", { name: "Weight" }).click();
    await page.getByRole("button", { name: "Weigh in" }).first().click();
    await page.getByLabel("Weight in lb").fill("179.4");
    await page.getByRole("button", { name: "Save weigh-in" }).click();
    await expect(page.getByText(/Saved 179.4 lb/)).toBeVisible();
  });

  test("coach answers using the user's data", async ({ page }) => {
    await signUpOrIn(page, "alice@fuel.test", "Alice");
    await page.goto("/coach");
    await page.getByRole("button", { name: "What should I eat tonight to hit my protein goal?" }).click();
    await expect(page.getByText(/grilled chicken/i)).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/coach.png` });
  });

  test("theme, export and sign out", async ({ page }) => {
    await signUpOrIn(page, "alice@fuel.test", "Alice");
    await page.goto("/profile/preferences");
    await page.getByRole("radio", { name: "Light", exact: true }).click();
    await expect(page.locator("html")).not.toHaveClass(/dark/);
    await page.getByRole("radio", { name: "Dark", exact: true }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await page.goto("/");
    await page.screenshot({ path: `${SHOTS}/home-dark.png`, fullPage: true });

    const csv = await page.request.get("/api/export?type=food_log");
    expect(csv.headers()["content-type"]).toContain("text/csv");
    const text = await csv.text();
    expect(text).toContain("Greek yogurt");
    expect(text.split("\r\n")[0]).toContain("calories_kcal");

    await page.goto("/profile");
    await page.getByRole("button", { name: "Sign out" }).click();
    await page.waitForURL(/login/);
  });

  test("security: another user cannot access Alice's data or admin APIs", async ({ page }) => {
    await signUpOrIn(page, "bob@fuel.test", "Bob");
    await completeOnboarding(page);
    const meal = await page.request.get(`/api/entries/${mealId}`);
    expect(meal.status()).toBe(404);
    const patch = await page.request.patch(`/api/entries/${mealId}`, { data: { version: 1, name: "hacked" } });
    expect(patch.status()).toBe(404);
    const del = await page.request.delete(`/api/entries/${mealId}`);
    expect(del.status()).toBe(404);
    const bad = await page.request.get(`/api/entries/not-a-uuid`);
    expect(bad.status()).toBe(400);
    for (const p of ["/api/admin/overview", "/api/admin/users", "/api/admin/settings", "/api/admin/usage"]) {
      expect((await page.request.get(p)).status()).toBe(403);
    }
    expect((await page.request.put("/api/admin/settings", { data: {} })).status()).toBe(403);
    const day = await (await page.request.get(`/api/day?date=${new Date().toLocaleDateString("en-CA")}`)).json();
    expect(day.entries).toHaveLength(0);
    await page.goto("/admin");
    await expect(page.getByText("Administrator access required")).toBeVisible();
    // Cron endpoints require the secret
    expect((await page.request.get("/api/cron/cleanup")).status()).toBe(401);
  });

  test("super-admin dashboard", async ({ page }) => {
    await signUpOrIn(page, "admin@fuel.test", "Admin");
    await completeOnboarding(page);
    await page.goto("/admin");
    await expect(page.getByText("AI spend this month")).toBeVisible();
    await expect(page.getByText("Cost by feature")).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/admin.png`, fullPage: true });
    await page.getByRole("radio", { name: "Users" }).click();
    await expect(page.getByText("alice@fuel.test").first()).toBeVisible();
    const ov = await (await page.request.get("/api/admin/overview?range=all")).json();
    expect(ov.totals.aiRequests).toBeGreaterThan(0);
    // Admin sees usage metadata, not meal content
    expect(JSON.stringify(ov)).not.toContain("Greek yogurt");
    const cleanup = await page.request.post("/api/admin/storage");
    expect(cleanup.ok()).toBeTruthy();
  });

  test("visual: iPhone widths in light and dark", async ({ page }) => {
    await signUpOrIn(page, "alice@fuel.test", "Alice");
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.evaluate(() => localStorage.setItem("fuel-theme", "system"));
      await page.request.patch("/api/me", { data: { theme: "system" } });
      for (const width of [375, 390, 393, 430]) {
        await page.setViewportSize({ width, height: 844 });
        await page.goto("/");
        await expect(page.getByTestId("calories-big")).toBeVisible();
        await page.waitForTimeout(700);
        // No horizontal overflow at any width
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
        await page.screenshot({ path: `${SHOTS}/home-${scheme}-${width}.png` });
      }
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`/meal/${mealId}`);
      await expect(page.getByTestId("meal-calories")).toBeVisible();
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${SHOTS}/meal-${scheme}.png` });
      await page.goto("/progress");
      await page.waitForSelector(".recharts-surface");
      await page.screenshot({ path: `${SHOTS}/progress-${scheme}.png` });
      await page.goto("/");
      await page.getByRole("button", { name: "Log food" }).click();
      await expect(page.getByText("Scan Food")).toBeVisible();
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${SHOTS}/logsheet-${scheme}.png` });
    }
  });
});
