import http from "http";
import { expect, test, type Page } from "@playwright/test";

/**
 * Regression for the 2026-11-28 report: a Garmin-imported 7-mile / 92-minute run
 * didn't change goals or analytics. A fake Garmin Personal API serves the exact
 * response shapes verified against the real service.
 */
const PASSWORD = "testpass123";
const SHOTS = "test-results/screens";
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });

const garmin = { dailies: false };
const DUR_S = 5525.31591796875;
function fakeGarmin() {
  return http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    const json = (b: unknown) => (res.writeHead(200, { "content-type": "application/json" }), res.end(JSON.stringify(b)));
    if (url.pathname.endsWith("/personal-api-key/token")) {
      res.writeHead(req.headers.authorization === "ApiKey fake-garmin-key-123456" ? 200 : 401);
      return res.end("header.eyJleHAiOjQxMDI0NDQ4MDB9.sig");
    }
    if (req.headers.authorization !== "Bearer header.eyJleHAiOjQxMDI0NDQ4MDB9.sig") return (res.writeHead(401), res.end());
    const d = today();
    if (url.pathname.startsWith("/usersummary-service/v2/dailysummaries"))
      return json({
        data: [
          {
            calendarDate: d,
            source: "garmin",
            includesActivityData: garmin.dailies,
            calories: garmin.dailies ? { burnedResting: 1170, burnedActive: 1050, burnedTotal: 2220 } : {},
            movement: { steps: garmin.dailies ? { goal: 10300, value: 16095, distanceInMeters: 12238 } : {} },
            intensityMinutes: { goal: 150, moderate: 88, vigorous: 3 },
          },
        ],
      });
    if (url.pathname.startsWith("/activitylist-service/activities/search/activities"))
      return json(
        url.searchParams.get("start") === "0"
          ? [{ activityId: 25228059286, activityName: "Tupelo Running", startTimeLocal: `${d} 10:04:55`, startTimeGMT: `${d} 16:04:55`, activityType: { typeId: 1, typeKey: "running" }, distance: 11277.419921875, duration: DUR_S, calories: 1001, steps: 14920 }]
          : [],
      );
    if (url.pathname.startsWith("/weight-service")) return json({ dailyWeightSummaries: [] });
    res.writeHead(404);
    res.end();
  });
}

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

/** Make reruns on a reused local stack deterministic. */
async function resetActivity(page: Page) {
  const ex = await (await page.request.get("/api/exercise")).json();
  for (const w of ex.exercise as Array<{ id: string; source: string; excluded: boolean }>) {
    if (w.source === "manual") await page.request.delete(`/api/exercise/${w.id}`);
    else if (w.excluded) await page.request.patch(`/api/exercise/${w.id}`, { data: { excluded: false } });
  }
}

const settings = { primary_source: "garmin", mode: "wearable", eat_back_pct: 75, baseline_kcal: 0, workout_allowance_kcal: 0, base_includes: "excludes_workouts", planned_adjust: true, max_adjust_kcal: null, macro_mode: "carbs_fats", protein_pct: 0, carb_pct: 70, fat_pct: 30 };
const KG = 94.8;
const netRun = Math.round(1001 - (KG * Math.round(DUR_S / 6) / 10) / 60); // duration is stored to 0.1 min

test.describe.serial("Garmin activity → goals & analytics", () => {
  let server: http.Server;
  test.beforeAll(async () => {
    server = fakeGarmin();
    await new Promise<void>((r) => server.listen(54399, "127.0.0.1", r));
  });
  test.afterAll(() => server.close());

  test("imported workout adjusts goals even without all-day data; all-day data takes over without double counting", async ({ page }) => {
    await signIn(page, "carol@fuel.test");
    await resetActivity(page);
    expect((await page.request.post("/api/weight", { data: { weight_kg: KG, local_date: today() } })).ok()).toBeTruthy();
    const me = await (await page.request.get("/api/me")).json();
    const base = me.goals.at(-1);

    // 1) Garmin returns the workout but no all-day calories/steps.
    garmin.dailies = false;
    const c = await page.request.post("/api/health/garmin/connect", { data: { apiKey: "fake-garmin-key-123456" } });
    expect(c.ok()).toBeTruthy();
    expect((await page.request.put("/api/activity/settings", { data: settings })).ok()).toBeTruthy();

    await page.goto("/");
    await expect(page.getByTestId("activity-status")).toContainText("Workouts synced · Daily activity unavailable");
    const wTotal = Math.round(netRun * 0.75);
    await expect(page.getByTestId("activity-bonus")).toContainText(`+${wTotal.toLocaleString()} kcal`);
    await expect(page.getByTestId("calories-big")).toHaveText((base.calories + wTotal).toLocaleString());
    await expect(page.getByTestId("activity-row").filter({ hasText: "Garmin" })).toContainText("1,001 kcal");
    await page.screenshot({ path: `${SHOTS}/activity-home-workouts-only.png`, fullPage: true });

    // 2) All-day data arrives: 1,050 active kcal × 75% = 788 — the run is inside it, not added again.
    garmin.dailies = true;
    expect((await page.request.post("/api/health/garmin/connect", { data: { apiKey: "fake-garmin-key-123456" } })).ok()).toBeTruthy();
    await page.reload();
    await expect(page.getByTestId("activity-status")).toContainText("Garmin Connect · synced");
    await expect(page.getByTestId("activity-bonus")).toContainText("+788 kcal");
    await expect(page.getByTestId("calories-big")).toHaveText((base.calories + 788).toLocaleString());
    await expect(page.getByText("16,095")).toBeVisible();

    // Repeated syncs never duplicate the workout.
    const ex = await (await page.request.get(`/api/exercise?from=${today()}&to=${today()}`)).json();
    expect(ex.exercise.filter((w: { source: string }) => w.source === "garmin")).toHaveLength(1);

    // Breakdown sheet.
    await page.getByTestId("activity-bonus").click();
    await expect(page.getByTestId("activity-bonus-sheet")).toContainText("All-day active calories from your watch");
    await page.screenshot({ path: `${SHOTS}/activity-breakdown.png` });
    await page.keyboard.press("Escape");

    // 3) Planning a workout adds a provisional amount; cancelling removes it.
    const plan = await (await page.request.post("/api/exercise", { data: { activity: "cycling", status: "planned", duration_min: 60, intensity: "moderate", local_date: today() } })).json();
    await page.reload();
    await expect(page.getByTestId("activity-bonus")).toHaveAttribute("aria-label", /planned workouts/);
    await page.request.patch(`/api/exercise/${plan.exercise.id}`, { data: { status: "cancelled" } });
    await page.reload();
    await expect(page.getByTestId("activity-bonus")).toHaveAttribute("aria-label", "Activity bonus: 788 calories added to your goal");

    // 4) Changing settings recalculates immediately (50% → +525).
    await page.request.put("/api/activity/settings", { data: { ...settings, eat_back_pct: 50 } });
    await page.reload();
    await expect(page.getByTestId("activity-bonus")).toContainText("+525 kcal");

    // 5) Workout-based mode with a manual workout updates immediately.
    await page.request.put("/api/activity/settings", { data: { ...settings, mode: "manual", eat_back_pct: 100 } });
    await page.request.post("/api/exercise", { data: { activity: "strength", status: "completed", duration_min: 30, calories: 200, local_date: today() } });
    await page.reload();
    await expect(page.getByTestId("activity-bonus")).toContainText(`+${(netRun + 200).toLocaleString()} kcal`);
    await page.request.put("/api/activity/settings", { data: settings });
  });

  test("Progress → Activity shows workouts, calories, steps and daily targets", async ({ page }) => {
    await signIn(page, "dave@fuel.test");
    await resetActivity(page);
    await page.request.post("/api/weight", { data: { weight_kg: KG, local_date: today() } });
    // A planned run is replaced by the imported one (never added to it).
    const plan = await (await page.request.post("/api/exercise", { data: { activity: "running", status: "planned", duration_min: 60, distance_km: 8, local_date: today() } })).json();
    garmin.dailies = true;
    await page.request.post("/api/health/garmin/connect", { data: { apiKey: "fake-garmin-key-123456" } });
    await page.request.put("/api/activity/settings", { data: settings });
    const after = await (await page.request.get(`/api/exercise?from=${today()}&to=${today()}`)).json();
    expect(after.exercise.find((w: { id: string }) => w.id === plan.exercise.id)).toMatchObject({ status: "completed", matched_entry_id: expect.any(String) });
    for (const days of [7, 30, 90]) {
      const h = await (await page.request.get(`/api/activity/history?days=${days}`)).json();
      expect(h.summary.workouts).toBe(1);
      expect(h.summary.workoutKcal).toBe(netRun);
      expect(h.summary.avgSteps).toBe(16095);
      expect(h.summary.avgActive).toBe(1050);
      expect(h.series.at(-1).adjustment).toBe(788);
    }
    await page.goto("/progress?tab=activity");
    await expect(page.getByTestId("workout-history")).toContainText("Running");
    await expect(page.getByTestId("workout-history")).toContainText("7.0 mi");
    await expect(page.getByRole("button", { name: "All-day active" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Steps" })).toBeVisible();
    await expect(page.getByText("+788 kcal").first()).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/activity-progress.png`, fullPage: true });

    // Excluding the imported run removes it from goals; including restores it.
    await page.getByTestId("workout-history").getByRole("button", { name: /Running/ }).first().click();
    await expect(page.getByText("Counts toward goal")).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/workout-detail.png` });
    await page.getByRole("button", { name: "Exclude from goals" }).click();
    const garminCounted = async () => (await (await page.request.get("/api/activity/history?days=7")).json()).workouts.some((w: { source: string; counted: boolean }) => w.source === "garmin" && w.counted);
    await expect.poll(garminCounted).toBe(false);
    // Re-sync must not bring it back as counted. (The plan it replaced is visible again and counts on its own.)
    await page.request.post("/api/health/garmin/connect", { data: { apiKey: "fake-garmin-key-123456" } });
    expect(await garminCounted()).toBe(false);

    // Dark mode render of Home.
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/");
    await page.screenshot({ path: `${SHOTS}/activity-home-dark.png`, fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });

  test("settings page: modes, preview and save", async ({ page }) => {
    await signIn(page, "erin@fuel.test");
    await page.request.put("/api/activity/settings", { data: { ...settings, primary_source: "manual", mode: "fixed" } });
    await page.goto("/profile/integrations");
    await expect(page.getByRole("radio", { name: /Automatic/ })).toHaveCount(0); // manual source hides Automatic
    await page.getByRole("radio", { name: /Workout-based/ }).click();
    await expect(page.getByTestId("settings-preview")).toContainText("Example");
    await page.getByRole("button", { name: "75%" }).click();
    await page.getByRole("button", { name: "Save activity settings" }).click();
    await expect(page.getByText(/Saved/)).toBeVisible();
    const st = await (await page.request.get("/api/activity/settings")).json();
    expect(st.settings.at(-1)).toMatchObject({ mode: "manual", eat_back_pct: 75 });
    await page.screenshot({ path: `${SHOTS}/activity-settings.png`, fullPage: true });
  });
});
