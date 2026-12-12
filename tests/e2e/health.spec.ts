import { expect, request as pwRequest, test, type Page } from "@playwright/test";

const SHOTS = "test-results/screens";
const PASSWORD = "testpass123";
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });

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
}

const baseSettings = { primary_source: "manual", mode: "manual", eat_back_pct: 50, baseline_kcal: 0, workout_allowance_kcal: 0, base_includes: "excludes_workouts", planned_adjust: true, max_adjust_kcal: null, macro_mode: "carbs_fats", carb_pct: 70, fat_pct: 30 };

test.describe.serial("Health, activity, weight & score", () => {
  test("manual workout: plan → provisional target → complete replaces estimate", async ({ page }) => {
    await signIn(page, "alice@fuel.test");
    expect((await page.request.put("/api/activity/settings", { data: baseSettings })).ok()).toBeTruthy();
    await page.request.put("/api/activity/plan", { data: { date: today(), plan: null, dismissed: false } });
    // Start from a day with no workouts (the check-in only asks when nothing is logged or synced yet).
    for (const w of (await (await page.request.get(`/api/exercise?from=${today()}&to=${today()}`)).json()).exercise) await page.request.delete(`/api/exercise/${w.id}`);
    // Weigh in first so estimates use a real body weight.
    await page.goto("/");
    await page.getByRole("button", { name: "Log food" }).click();
    await page.getByRole("button", { name: "Weigh In" }).click();
    await page.getByLabel("Weight in lb").fill("176.4");
    await page.getByRole("button", { name: "Save weigh-in" }).click();
    await expect(page.getByText(/Saved 176.4 lb/)).toBeVisible();

    await page.goto("/");
    await expect(page.getByText("What's your activity plan today?")).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/home-checkin.png` });
    await page.getByRole("button", { name: /Workout/ }).first().click();
    await page.getByRole("button", { name: /Running/ }).click();
    await page.getByLabel("Distance (mi)").fill("5");
    await expect(page.getByText(/≈ \d+ kcal/)).toBeVisible();
    await expect(page.getByText("Planned calorie target")).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/workout-sheet.png` });
    await page.getByRole("button", { name: "Plan workout" }).click();
    await expect(page.getByTestId("activity-bonus")).toHaveAttribute("aria-label", /from planned workouts/);
    const planned = Number((await page.getByTestId("activity-bonus").textContent())!.replace(/,/g, "").match(/\+(\d+)/)![1]);
    expect(planned).toBeGreaterThan(250);
    await page.screenshot({ path: `${SHOTS}/home-activity.png`, fullPage: true });

    await page.getByTestId("activity-row").filter({ hasText: "Planned" }).getByRole("button").first().click();
    await page.getByPlaceholder(/Calories from watch/).fill("500");
    await page.getByRole("button", { name: "Mark complete" }).click();
    await expect(page.getByTestId("activity-bonus")).toHaveText(/\+250 kcal/); // 500 × 50%, planned estimate replaced, not added
    await page.getByTestId("activity-bonus").click();
    await expect(page.getByText("Today's goal")).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/adjustment-sheet.png` });
  });

  test("Apple Health: pairing code → Shortcut sync → dashboard; reuse & revocation rejected", async ({ page, baseURL }) => {
    await signIn(page, "alice@fuel.test");
    const { code } = await (await page.request.post("/api/health/pairing-code")).json();
    expect(code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);

    // The Shortcut has no Point & Eat session — only the code / key.
    const shortcut = await pwRequest.newContext({ baseURL });
    const pair = await shortcut.post("/api/health/pair", { data: { code: code.toLowerCase().replace("-", ""), device: "Test iPhone" } });
    expect(pair.ok()).toBeTruthy();
    const { token } = await pair.json();
    expect(token).toMatch(/^fhs_/);
    expect((await shortcut.post("/api/health/pair", { data: { code } })).status()).toBe(400); // single use

    const auth = { Authorization: `Bearer ${token}` };
    const s1 = await shortcut.post("/api/health/sync", { headers: auth, data: { version: 1, date: today(), active_kcal: "250", steps: 3000, sent_at: new Date(Date.now() - 60_000).toISOString() } });
    expect(s1.ok()).toBeTruthy();
    const s2 = await shortcut.post("/api/health/sync", { headers: auth, data: { version: 1, date: today(), active_kcal: 650, steps: 8426, exercise_min: 42, sent_at: new Date().toISOString() } });
    expect((await s2.json()).message).toContain("650");
    // Older snapshot doesn't overwrite newer; user_id in payload is ignored.
    await shortcut.post("/api/health/sync", { headers: auth, data: { version: 1, date: today(), active_kcal: 100, user_id: "11111111-1111-1111-1111-111111111111", sent_at: new Date(Date.now() - 3_600_000).toISOString() } });
    expect((await shortcut.post("/api/health/sync", { headers: { Authorization: "Bearer fhs_invalidinvalidinvalidinvalidinvalid" }, data: { active_kcal: 1 } })).status()).toBe(401);
    expect((await shortcut.post("/api/health/sync", { headers: auth, data: "not json" })).status()).toBe(400);
    // Sync key cannot read anything
    expect((await shortcut.get("/api/day?date=" + today(), { headers: auth })).status()).toBe(401);

    // Use Apple Health as the source with wearable adjustment
    await page.request.put("/api/activity/settings", { data: { ...baseSettings, primary_source: "apple_health", mode: "wearable", baseline_kcal: 200, eat_back_pct: 75 } });
    await page.goto("/");
    await expect(page.getByText("650").first()).toBeVisible();
    await expect(page.getByText("8,426")).toBeVisible();
    // max(all-day 650 − 200 baseline, completed workout 500) × 75% — never the sum
    await expect(page.getByTestId("activity-bonus")).toHaveText(/\+375 kcal/);
    await page.goto("/profile/integrations");
    await expect(page.getByText("Connected").first()).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/integrations.png`, fullPage: true });

    // Disconnect revokes the key
    expect((await page.request.delete("/api/health/apple_health", { data: { deleteData: false } })).ok()).toBeTruthy();
    expect((await shortcut.post("/api/health/sync", { headers: auth, data: { active_kcal: 700 } })).status()).toBe(401);
    await page.request.put("/api/activity/settings", { data: baseSettings });
  });

  test("wizards, weight analytics, Health Score render", async ({ page }) => {
    await signIn(page, "alice@fuel.test");
    await page.goto("/profile/integrations/apple-health");
    await page.getByRole("button", { name: "Get started" }).click();
    await expect(page.getByText("Install the shortcut")).toBeVisible();
    await page.getByRole("button", { name: /already have the shortcut|I added it/ }).click();
    await page.getByRole("button", { name: "Get my code" }).click();
    await expect(page.getByLabel("Pairing code")).toHaveText(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    await page.screenshot({ path: `${SHOTS}/apple-wizard-pair.png` });

    await page.goto("/profile/integrations/garmin");
    await page.getByRole("button", { name: /Direct connection/ }).click();
    await expect(page.getByRole("link", { name: /Open Garmin Connect/ })).toHaveAttribute("href", /personalApiToken/);

    await page.goto("/progress?tab=weight");
    await expect(page.getByText("Current weight")).toBeVisible();
    for (const r of ["1W", "1M", "6M", "1Y", "All"]) await page.getByRole("radio", { name: r, exact: true }).click();
    await page.getByRole("radio", { name: "3M", exact: true }).click();
    await page.screenshot({ path: `${SHOTS}/weight.png`, fullPage: true });

    await page.goto("/health-score");
    await expect(page.getByText("How is my score calculated?")).toBeVisible();
    await expect(page.getByText("Calories").first()).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/health-score.png`, fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });

  test("security: another user can't see or write Alice's health data", async ({ page }) => {
    await signIn(page, "bob@fuel.test");
    const status = await (await page.request.get("/api/health/status")).json();
    expect(status.integrations).toHaveLength(0);
    expect(status.latest).toHaveLength(0);
    const hist = await (await page.request.get("/api/activity/history?days=7")).json();
    expect(hist.series.every((d: { active_kcal: number | null }) => d.active_kcal === null)).toBe(true);
    const w = await (await page.request.get("/api/weight")).json();
    expect(w.weights.some((x: { weight_kg: number }) => Math.abs(x.weight_kg - 80.01) < 0.05)).toBe(false);
    expect((await page.request.get("/api/admin/integrations")).status()).toBe(403);
  });

  test("calorie card toggles eaten/remaining (persisted) and calendar shows goal indicators", async ({ page }) => {
    await signIn(page, "alice@fuel.test");
    await page.request.patch("/api/me", { data: { preferences: { calorieDisplay: "remaining" } } });
    await page.goto("/");
    await expect(page.getByText("Calories remaining")).toBeVisible();
    await expect(page.getByText("left").first()).toBeVisible();
    await page.getByTestId("calorie-card").click();
    await expect(page.getByText("Calories eaten")).toBeVisible();
    await expect(page.getByText("eaten", { exact: true }).first()).toBeVisible(); // macro cards switch too
    await page.screenshot({ path: `${SHOTS}/home-consumed.png` });
    await page.waitForTimeout(600);
    await page.reload();
    await expect(page.getByText("Calories eaten")).toBeVisible(); // persisted
    await page.getByTestId("calorie-card").click();
    await expect(page.getByText("Calories remaining")).toBeVisible();

    // Today is in progress (blue); a past logged day is assessed; future days have no dot.
    const todayBtn = page.locator(`[data-date="${today()}"]`);
    await expect(todayBtn.locator("[data-achievement]")).toHaveAttribute("data-achievement", "in_progress");
    const week = await (await page.request.get(`/api/achievements?from=2026-01-01&to=2026-02-28`)).json();
    expect(Object.values(week.days).every((v) => v === "insufficient")).toBe(true);
    // Marking today done turns it into an assessed day.
    await page.request.put("/api/day/status", { data: { date: today(), completed: true } });
    await page.reload();
    await expect(todayBtn.locator("[data-achievement]")).toHaveAttribute("data-achievement", /met|missed/);
    await page.request.put("/api/day/status", { data: { date: today(), completed: false } });

    await page.getByRole("button", { name: "Open calendar" }).click();
    await expect(page.getByText("Calorie goal met")).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/month-picker.png` });
    expect((await page.request.get(`/api/achievements?from=2026-01-01&to=2026-12-31`)).status()).toBe(400);
  });
});
