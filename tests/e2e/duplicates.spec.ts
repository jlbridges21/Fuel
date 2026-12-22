import { expect, request as pwRequest, test, type APIRequestContext, type Page } from "@playwright/test";

/** Duplicate workouts: manual + Apple Health copies of one session are counted once, with clear recovery. */
const PASSWORD = "testpass123";
const SHOTS = "test-results/screens";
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
  const skip = page.getByRole("button", { name: "Skip" });
  if (await skip.waitFor({ timeout: 5000 }).then(() => true, () => false)) {
    await skip.click();
    await page.getByRole("button", { name: "Start using Point & Eat" }).click();
    await page.waitForURL((u) => !u.pathname.startsWith("/onboarding"));
  }
}

async function reset(page: Page) {
  const ex = await (await page.request.get("/api/exercise")).json();
  for (const w of ex.exercise as Array<{ id: string; source: string }>) if (w.source === "manual") await page.request.delete(`/api/exercise/${w.id}`);
  const ex2 = await (await page.request.get("/api/exercise")).json();
  for (const w of ex2.exercise as Array<{ id: string; excluded: boolean }>) if (w.excluded) await page.request.patch(`/api/exercise/${w.id}`, { data: { excluded: false } });
}

async function pairShortcut(page: Page, baseURL: string) {
  const { code } = await (await page.request.post("/api/health/pairing-code")).json();
  const shortcut = await pwRequest.newContext({ baseURL });
  const { token } = await (await shortcut.post("/api/health/pair", { data: { code, device: "Test iPhone" } })).json();
  return { shortcut, auth: { Authorization: `Bearer ${token}` } };
}

const settings = { primary_source: "apple_health", mode: "manual", eat_back_pct: 100, baseline_kcal: 0, workout_allowance_kcal: 0, base_includes: "excludes_workouts", planned_adjust: true, max_adjust_kcal: null, macro_mode: "carbs_fats", protein_pct: 0, carb_pct: 70, fat_pct: 30 };
const bonus = (page: Page) => page.getByTestId("activity-bonus");

async function sync(shortcut: APIRequestContext, auth: Record<string, string>, workouts: unknown[]) {
  const r = await shortcut.post("/api/health/sync", { headers: auth, data: { version: 1, date: today(), steps: 12000, workouts } });
  expect(r.ok()).toBeTruthy();
}

test.describe.serial("Duplicate workouts", () => {
  test("manual run then the same run from Apple Health → counted once, undo, remove & re-sync", async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page, "frank@fuel.test");
    await reset(page);
    const { shortcut, auth } = await pairShortcut(page, baseURL!);
    expect((await page.request.put("/api/activity/settings", { data: settings })).ok()).toBeTruthy();

    // Manual 100-min run logged now, with an explicit 800 kcal.
    await page.request.post("/api/exercise", { data: { activity: "running", status: "completed", duration_min: 100, distance_km: 16, calories: 800, local_date: today() } });
    const start = new Date(Date.now() - 105 * 60_000).toISOString();
    const run = { id: "ah-run-1", type: "HKWorkoutActivityTypeRunning", start, duration_min: 102, distance: 10.13, active_kcal: 830 };
    await sync(shortcut, auth, [run]);

    await page.goto("/");
    const sheet = page.getByTestId("duplicate-sheet");
    await expect(page.getByText("Duplicate calories removed")).toBeVisible();
    await expect(sheet).toContainText("Manual entry");
    await expect(sheet).toContainText("Apple Health");
    await page.screenshot({ path: `${SHOTS}/duplicate-auto.png` });
    await expect(bonus(page)).toContainText("+830 kcal");

    // Undo → both count.
    await page.getByRole("button", { name: /Undo — they were separate/ }).click();
    await expect(bonus(page)).toContainText("+1,630 kcal");
    // Not shown again after resolving.
    await page.reload();
    await expect(page.getByTestId("daily-activity")).toBeVisible();
    await expect(page.getByText("Duplicate calories removed")).toHaveCount(0);

    // Re-syncing the same workout doesn't create a second copy or re-ask.
    await sync(shortcut, auth, [run]);
    const ex = await (await page.request.get(`/api/exercise?from=${today()}&to=${today()}`)).json();
    expect(ex.exercise.filter((w: { source: string }) => w.source === "apple_health")).toHaveLength(1);

    // Swipe left on the Apple Health row → Remove → Undo restores it.
    await page.reload();
    const rows = page.getByTestId("activity-row");
    await expect(rows).toHaveCount(2);
    const ahRow = rows.filter({ hasText: "Apple Health" });
    await ahRow.scrollIntoViewIfNeeded();
    const box = (await ahRow.boundingBox())!;
    // Real touch events (what the iPhone sends), via the DevTools protocol.
    const cdp = await page.context().newCDPSession(page);
    const y0 = box.y + box.height / 2;
    const x0 = box.x + box.width - 40;
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: x0, y: y0 }] });
    for (let i = 1; i <= 10; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x0 - i * 12, y: y0 + i * 0.5 }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(ahRow.locator("..")).toHaveAttribute("style", /translateX\(-88px\)/);
    await page.screenshot({ path: `${SHOTS}/swipe-remove.png` });
    await page.getByRole("button", { name: "Remove", exact: true }).click();
    await expect(bonus(page)).toContainText("+800 kcal");
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(bonus(page)).toContainText("+1,630 kcal");

    // Remove via the ⋯ menu, then sync again: it stays removed (tombstone).
    await page.getByRole("button", { name: "More actions for Running" }).last().click();
    await page.getByRole("button", { name: /Remove from Point & Eat/ }).click();
    await expect(bonus(page)).toContainText("+800 kcal");
    await sync(shortcut, auth, [run]);
    await page.reload();
    await expect(bonus(page)).toContainText("+800 kcal");

    // Manage shows it under Excluded and can restore it.
    await page.getByTestId("manage-activity-open").click();
    const manage = page.getByTestId("manage-activity");
    await manage.getByRole("button", { name: /Excluded & duplicates/ }).click();
    await page.screenshot({ path: `${SHOTS}/manage-activity.png` });
    await manage.getByRole("button", { name: "Restore", exact: true }).click();
    await expect(bonus(page)).toContainText("+1,630 kcal");
  });

  test("uncertain match asks; keep manual; deleting a manual workout; previous dates", async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page, "gina@fuel.test");
    await reset(page);
    const { shortcut, auth } = await pairShortcut(page, baseURL!);
    await page.request.put("/api/activity/settings", { data: settings });

    await page.request.post("/api/exercise", { data: { activity: "cycling", status: "completed", duration_min: 60, calories: 400, local_date: today() } });
    await sync(shortcut, auth, [{ id: "ah-bike-1", type: "Cycling", start: new Date(Date.now() - 90 * 60_000).toISOString(), duration_min: 78, active_kcal: 520 }]);
    await page.goto("/");
    await expect(page.getByText("Duplicate workout?")).toBeVisible();
    await expect(bonus(page)).toContainText("+520 kcal"); // provisionally counted once
    await page.screenshot({ path: `${SHOTS}/duplicate-uncertain.png` });
    await page.getByRole("button", { name: "Keep manual entry" }).click();
    await expect(bonus(page)).toContainText("+400 kcal");

    // A genuinely separate workout counts on its own.
    await page.request.post("/api/exercise", { data: { activity: "strength", status: "completed", duration_min: 30, calories: 150, local_date: today() } });
    await page.reload();
    await expect(bonus(page)).toContainText("+550 kcal");

    // Delete the strength session from the menu; it is gone once the Undo window passes.
    await page.getByRole("button", { name: "More actions for Strength Training" }).click();
    await page.getByRole("button", { name: "Delete workout" }).click();
    await expect(bonus(page)).toContainText("+400 kcal");
    await expect
      .poll(async () => (await (await page.request.get(`/api/exercise?from=${today()}&to=${today()}`)).json()).exercise.some((w: { activity: string }) => w.activity === "strength"), { timeout: 15_000 })
      .toBe(false);

    // Activity bonus sheet.
    await bonus(page).click();
    await expect(page.getByTestId("activity-bonus-sheet")).toContainText("Today's goal");
    await page.screenshot({ path: `${SHOTS}/activity-bonus-sheet.png` });
    await page.keyboard.press("Escape");

    // Previous dates can be managed too.
    const y = new Date(Date.now() - 86_400_000).toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
    await page.request.post("/api/exercise", { data: { activity: "walking", status: "completed", duration_min: 40, calories: 120, local_date: y } });
    // On Sundays yesterday is in the previous week of the strip.
    if (!(await page.locator(`[data-date="${y}"]`).isVisible())) await page.getByRole("button", { name: "Previous week" }).click();
    await page.locator(`[data-date="${y}"]`).click();
    await page.getByTestId("manage-activity-open").click();
    await expect(page.getByTestId("manage-activity")).toContainText("Walking");

    await page.emulateMedia({ colorScheme: "dark" });
    await page.screenshot({ path: `${SHOTS}/manage-activity-dark.png` });
  });
});
