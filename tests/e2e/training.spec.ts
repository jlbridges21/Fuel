import { expect, test, type Page } from "@playwright/test";

/**
 * Phase 2: the guided "Change goal" flow (dietitian-designed targets, safe
 * minimum, history), and training-aware macros from a Runna-style calendar feed
 * plus lifting days. Runs on the local stack (calendar fixture served by it).
 */
const PASSWORD = "testpass123";
const FEED = `http://127.0.0.1:${process.env.FUEL_STACK_PORT ?? 54321}/fixtures/training.ics`;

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

test("Change goal: a short guided flow sets sound targets, keeps history, and warns below the safe minimum", async ({ page }) => {
  await signIn(page, "jade@fuel.test");
  await page.request.put("/api/activity/settings", {
    data: { primary_source: "manual", mode: "fixed", eat_back_pct: 50, baseline_kcal: 0, workout_allowance_kcal: 0, base_includes: "unknown", planned_adjust: true, max_adjust_kcal: null, macro_mode: "carbs_fats", carb_pct: 70, fat_pct: 30 },
  });
  await page.goto("/profile/goals");
  await expect(page.getByRole("button", { name: /Recalculate/ })).toHaveCount(0);
  await page.getByRole("link", { name: /Change goal/ }).click();
  await page.waitForURL(/\/profile\/goals\/change/);

  await page.getByRole("button", { name: /^Lose fat(?!\s*&)/ }).click();
  await page.getByRole("button", { name: "Continue" }).click();

  await page.getByLabel(/Current weight/).fill("200");
  await page.getByLabel(/Goal weight/).fill("180");
  await page.getByRole("button", { name: /Steady/ }).click();
  // Profile details are only asked when they're missing (first run on a fresh account).
  if (await page.getByText("A few details for accurate targets").isVisible()) {
    await page.getByRole("radio", { name: "Male", exact: true }).click();
    await page.getByLabel("Date of birth").fill("1990-05-20");
    await page.getByLabel("Height (ft)").fill("5");
    await page.getByLabel("(in)").fill("10");
  }
  await page.getByRole("button", { name: "Continue" }).click();

  await page.getByRole("button", { name: /Some walking/ }).click();
  await page.getByRole("button", { name: "Continue" }).click();

  await page.getByRole("group", { name: "Run days per week" }).getByRole("button", { name: "3" }).click();
  // Lifting days are pre-filled from last time; select Monday and Wednesday only.
  for (const d of ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]) {
    const b = page.getByRole("button", { name: d });
    const want = d === "Monday" || d === "Wednesday";
    if ((await b.getAttribute("aria-pressed")) !== String(want)) await b.click();
  }
  await page.getByRole("button", { name: "Continue" }).click();

  await page.getByRole("button", { name: /Balanced/ }).click();
  await page.getByRole("button", { name: "See my targets" }).click();
  await expect(page.getByTestId("plan-review")).toBeVisible();
  await expect(page.getByText(/weeks to your goal weight/)).toBeVisible();
  await page.getByRole("button", { name: "Save my new goal" }).click();
  await page.waitForURL(/\/profile\/goals$/);

  const me = await (await page.request.get("/api/me")).json();
  const g = me.goals.at(-1);
  // 90.7 kg man, 5'10", 36: sensible fat-loss targets.
  expect(g.calories).toBeGreaterThanOrEqual(1900);
  expect(g.calories).toBeLessThanOrEqual(2700);
  expect(g.protein_g).toBeGreaterThanOrEqual(150);
  expect(g.carbs_g).toBeGreaterThanOrEqual(3 * 90.7 - 3); // runs 3x/week
  expect(Math.abs(g.protein_g * 4 + g.carbs_g * 4 + g.fat_g * 9 - g.calories)).toBeLessThanOrEqual(15);
  expect(me.profile.preferences.training.liftDays).toEqual([1, 3]);
  expect(me.health.goal).toBe("lose");
  const hist = await (await page.request.get("/api/goals/history")).json();
  expect(hist.history.length).toBeGreaterThanOrEqual(2); // previous targets are restorable

  // Manually going below the safe minimum shows a calm warning with a one-tap fix.
  await page.getByLabel("Daily calories").fill("1100");
  await expect(page.getByTestId("calorie-floor-warning")).toBeVisible();
  await page.getByRole("button", { name: /Use 1,\d{3} cal/ }).click();
  await expect(page.getByTestId("calorie-floor-warning")).toHaveCount(0);
});

test("Training plan: a Runna calendar link plans carbs before long runs; lifting days add protein", async ({ page }) => {
  await signIn(page, "jade@fuel.test");
  await page.goto("/profile/training");
  await page.getByLabel("Calendar link").fill(FEED);
  await page.getByRole("button", { name: "Connect" }).click();
  await expect(page.getByTestId("calendar-connected")).toBeVisible();
  await expect(page.getByText("Long Run · 10 mi")).toBeVisible();
  await expect(page.getByTestId("calendar-connected").getByText("Long run", { exact: true })).toBeVisible();
  await expect(page.getByText("Upper body strength")).toBeVisible();
  await expect(page.getByText("Rest day")).toHaveCount(0);

  // Home: strength today + long run tomorrow → both shifts, calories unchanged.
  await page.goto("/");
  const fueling = page.getByTestId("fueling");
  await expect(fueling).toContainText(/Long run tomorrow · \+\d+ g carbs/);
  await expect(fueling).toContainText(/Lifting day · \+\d+ g protein/);

  // Turning it off removes the shift.
  await page.request.patch("/api/me", { data: { preferences: { training: { macros: false } } } });
  await page.reload();
  await expect(page.getByTestId("calorie-card")).toBeVisible();
  await expect(page.getByTestId("fueling")).toHaveCount(0);
  await page.request.patch("/api/me", { data: { preferences: { training: { macros: true } } } });

  // Bad links get a clear message; removing the plan deletes its sessions.
  await page.goto("/profile/training");
  await page.getByRole("button", { name: "Remove" }).click();
  await page.getByRole("button", { name: "Remove plan" }).click();
  await expect(page.getByTestId("connect-calendar")).toBeVisible();
  const r = await page.request.post("/api/training/calendar", { data: { url: "https://localhost.invalid/feed.ics" } });
  expect(r.ok()).toBe(false);
  const t = await (await page.request.get("/api/training")).json();
  expect(t.sessions).toHaveLength(0);
});
