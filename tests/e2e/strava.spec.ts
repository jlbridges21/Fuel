import http from "http";
import { expect, test, type Page } from "@playwright/test";

/**
 * Strava end to end against a local mock of Strava's OAuth + API v3 (shapes from
 * developers.strava.com). Covers: Connect with Strava → approve → return →
 * 30-day import → primary source → goal adjustment → webhook create/delete →
 * privacy → disconnect (revokes and deletes). Never touches the real Strava.
 */
const PASSWORD = "testpass123";
const SHOTS = "test-results/screens";
const MOCK = 54398;
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
const ATHLETE = 777001;

const mock = { deauthorized: 0, approve: true, extraActivity: false, deleted: new Set<string>() };

function activity(id: number, o: Record<string, unknown> = {}) {
  const d = today();
  return {
    id,
    name: "Evening Run", // titles must never be stored
    type: "Run",
    sport_type: "Run",
    start_date: `${d}T23:00:00Z`,
    start_date_local: `${d}T17:00:00Z`,
    moving_time: 1800,
    elapsed_time: 1900,
    distance: 5000,
    private: false,
    visibility: "everyone",
    external_id: "apple_watch_upload.fit",
    ...o,
  };
}

function fakeStrava() {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    const body = await new Promise<string>((r) => {
      let b = "";
      req.on("data", (c) => (b += c));
      req.on("end", () => r(b));
    });
    const form = new URLSearchParams(body);
    const json = (b: unknown, status = 200) => (res.writeHead(status, { "content-type": "application/json" }), res.end(JSON.stringify(b)));

    if (url.pathname === "/oauth/authorize" || url.pathname === "/oauth/mobile/authorize") {
      // Simulates the athlete tapping "Authorize" (or "Cancel") on Strava's screen.
      const back = new URL(url.searchParams.get("redirect_uri")!);
      back.searchParams.set("state", url.searchParams.get("state")!);
      if (mock.approve) {
        back.searchParams.set("code", "e2e-auth-code");
        back.searchParams.set("scope", url.searchParams.get("scope")!);
      } else back.searchParams.set("error", "access_denied");
      res.writeHead(302, { location: back.toString() });
      return res.end();
    }
    if (url.pathname === "/oauth/token") {
      if (form.get("client_secret") !== "e2e-strava-secret") return json({ message: "Bad Request" }, 400);
      if (form.get("grant_type") === "authorization_code" && form.get("code") !== "e2e-auth-code") return json({ message: "Bad Request" }, 400);
      return json({ token_type: "Bearer", access_token: "e2e-access", refresh_token: "e2e-refresh", expires_at: Math.floor(Date.now() / 1000) + 6 * 3600, athlete: { id: ATHLETE, firstname: "Dad" } });
    }
    if (url.pathname === "/oauth/deauthorize") {
      mock.deauthorized++;
      return json({ access_token: form.get("access_token") });
    }
    if (req.headers.authorization !== "Bearer e2e-access") return json({ message: "Authorization Error" }, 401);
    if (url.pathname === "/api/v3/athlete/activities") {
      if (url.searchParams.get("page") !== "1") return json([]);
      const list = [activity(9001), activity(9003, { sport_type: "Walk", type: "Walk", private: true, visibility: "only_me", start_date: `${today()}T15:00:00Z`, start_date_local: `${today()}T09:00:00Z` })];
      if (mock.extraActivity) list.push(activity(9002, { sport_type: "WeightTraining", type: "WeightTraining", distance: 0, start_date: `${today()}T13:00:00Z`, start_date_local: `${today()}T07:00:00Z` }));
      return json(list.filter((a) => !mock.deleted.has(String(a.id))));
    }
    const m = url.pathname.match(/^\/api\/v3\/activities\/(\d+)$/);
    if (m) {
      if (mock.deleted.has(m[1])) return json({ message: "Record Not Found" }, 404);
      if (m[1] === "9001") return json({ ...activity(9001), calories: 480, device_name: "Apple Watch Series 9" });
      if (m[1] === "9002") return json({ ...activity(9002, { sport_type: "WeightTraining", type: "WeightTraining", distance: 0, start_date: `${today()}T13:00:00Z`, start_date_local: `${today()}T07:00:00Z` }), calories: 0, device_name: "Apple Watch Series 9" });
      if (m[1] === "9003") return json({ ...activity(9003, { private: true, visibility: "only_me" }), calories: 120 });
    }
    json({ message: "Record Not Found" }, 404);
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

type Ex = { id: string; source: string; activity: string; calories: number | null; calories_source: string; external_id: string | null; source_meta: Record<string, unknown> | null; retain_until: string | null };
const stravaRows = async (page: Page) => ((await (await page.request.get(`/api/day?date=${today()}`)).json()).exercise as Ex[]).filter((w) => w.source === "strava");
const webhook = (page: Page, ev: Record<string, unknown>) => page.request.post("/api/strava/webhook", { data: { owner_id: ATHLETE, subscription_id: 1, event_time: Math.floor(Date.now() / 1000), updates: {}, ...ev } });

const settings = { primary_source: "manual", mode: "manual", eat_back_pct: 50, baseline_kcal: 0, workout_allowance_kcal: 0, base_includes: "excludes_workouts", planned_adjust: true, max_adjust_kcal: null, macro_mode: "carbs_fats", protein_pct: 0, carb_pct: 70, fat_pct: 30 };

test.describe.serial("Strava: connect, sync, webhooks, disconnect", () => {
  let server: http.Server;
  test.beforeAll(async () => {
    server = fakeStrava();
    await new Promise<void>((r) => server.listen(MOCK, "127.0.0.1", r));
  });
  test.afterAll(() => server.close());

  test("Connect with Strava imports recent workouts and adjusts goals", async ({ page }) => {
    await signIn(page, "dad@fuel.test");
    await page.request.delete("/api/health/strava", { data: {} }); // clean slate on reruns
    expect((await page.request.put("/api/activity/settings", { data: settings })).ok()).toBeTruthy();
    expect((await page.request.post("/api/weight", { data: { weight_kg: 80, local_date: today() } })).ok()).toBeTruthy(); // estimates need a body weight

    await page.goto("/profile/integrations");
    await expect(page.getByTestId("strava-card")).toContainText("Recommended for Apple Watch");
    await page.screenshot({ path: `${SHOTS}/integrations-strava.png`, fullPage: true });
    await page.getByTestId("strava-card").getByText("Connect").click();
    await expect(page.getByText("Send Apple Watch workouts to Strava")).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/strava-connect.png`, fullPage: true });

    // Cancelling on Strava's screen connects nothing.
    mock.approve = false;
    await page.getByRole("button", { name: "Connect with Strava" }).click();
    await expect(page.getByText("Strava access wasn't granted")).toBeVisible();
    mock.approve = true;

    await page.getByRole("button", { name: "Connect with Strava" }).click();
    await expect(page.getByTestId("strava-connected")).toBeVisible();
    await expect(page.getByTestId("strava-connected")).toContainText("Dad's account");
    await expect.poll(async () => (await stravaRows(page)).length, { timeout: 20_000 }).toBe(1);
    const [run] = await stravaRows(page);
    // Detailed calories, device and sport kept; the private walk is skipped; no title stored.
    expect(run).toMatchObject({ external_id: "9001", activity: "running", calories: 480, calories_source: "imported" });
    expect(run.source_meta).toMatchObject({ sportType: "Run", device: "Apple Watch Series 9", private: false });
    expect(JSON.stringify(run)).not.toContain("Evening Run");
    expect(new Date(run.retain_until!).getTime()).toBeGreaterThan(Date.now());
    await page.screenshot({ path: `${SHOTS}/strava-connected.png`, fullPage: true });

    // With no other source connected, Strava becomes the activity source automatically → 480 kcal × 50% = +240.
    await expect.poll(async () => (await (await page.request.get("/api/health/status")).json()).settings.at(-1).primary_source).toBe("strava");
    await page.reload();
    await expect(page.getByTestId("strava-connected")).toBeVisible();
    await expect(page.getByRole("button", { name: "Use Strava" })).toBeHidden();
    await page.goto("/");
    await expect(page.getByTestId("activity-status")).toContainText("Strava");
    await expect(page.getByTestId("activity-bonus")).toContainText("+240 kcal");
    await page.screenshot({ path: `${SHOTS}/home-strava.png`, fullPage: true });

    // Apple Health is primary but doesn't have the run: it adds nothing, and the user is asked about switching.
    expect((await page.request.put("/api/activity/settings", { data: { ...settings, primary_source: "apple_health", mode: "wearable" } })).ok()).toBeTruthy();
    await page.reload();
    const prompt = page.getByTestId("source-prompt");
    await expect(page.getByText("Strava logged an activity Apple Health doesn't have")).toBeVisible();
    await expect(prompt).toContainText("480 kcal");
    await page.waitForTimeout(600); // sheet animation
    await page.screenshot({ path: `${SHOTS}/source-prompt.png` });
    await page.getByRole("button", { name: "Keep Apple Health" }).click();
    await expect(prompt).toBeHidden();
    await expect(page.getByTestId("activity-adjustment")).toContainText("+0 kcal");
    // Asked once per workout, but the card can reopen it.
    await page.reload();
    await expect(page.getByTestId("source-prompt-open")).toBeVisible();
    await expect(prompt).toBeHidden();
    await page.getByTestId("source-prompt-open").click();
    await page.getByRole("button", { name: "Make Strava my primary source" }).click();
    await expect(page.getByTestId("activity-bonus")).toContainText("+240 kcal");
    await expect(page.getByTestId("activity-status")).toContainText("Strava");
    await expect(page.getByTestId("source-prompt-open")).toBeHidden();
    await expect(prompt).toBeHidden();

    // Workout detail: attribution and the required "View on Strava" link.
    await page.getByTestId("activity-row").filter({ hasText: "Running" }).getByRole("button").first().click();
    const link = page.getByRole("link", { name: "View on Strava" });
    await expect(link).toHaveAttribute("href", "https://www.strava.com/activities/9001");
    await expect(page.getByText("Apple Watch Series 9")).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/strava-workout-detail.png` });

    // Progress → Activity → workout history: the same attribution must be there too.
    await page.goto("/progress?tab=activity");
    await page.getByText(/Strava-reported/).first().click();
    await expect(page.getByRole("link", { name: "View on Strava" })).toHaveAttribute("href", "https://www.strava.com/activities/9001");
    await expect(page.getByRole("dialog").getByAltText("Powered by Strava").first()).toBeAttached();
  });

  test("webhooks: validation, new workout, deletion", async ({ page }) => {
    await signIn(page, "dad@fuel.test");
    const bad = await page.request.get("/api/strava/webhook?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=abc");
    expect(bad.status()).toBe(403);
    const good = await page.request.get("/api/strava/webhook?hub.mode=subscribe&hub.verify_token=e2e-verify-token&hub.challenge=15f7d1a91c1f40f8a748fd134752feb3");
    expect(await good.json()).toEqual({ "hub.challenge": "15f7d1a91c1f40f8a748fd134752feb3" });

    // New strength workout without calories → Point & Eat estimate.
    mock.extraActivity = true;
    expect((await webhook(page, { object_type: "activity", object_id: 9002, aspect_type: "create" })).ok()).toBeTruthy();
    await expect.poll(async () => (await stravaRows(page)).map((w) => w.external_id).sort(), { timeout: 15_000 }).toEqual(["9001", "9002"]);
    const strength = (await stravaRows(page)).find((w) => w.external_id === "9002")!;
    // 30 min moderate strength, 80 kg: (5 − 1) × 3.5 × 80 × 30 / 200 = 168 → 170 kcal.
    expect(strength).toMatchObject({ activity: "strength", calories_source: "estimate", calories: 170 });

    // Events for athletes who aren't connected are ignored.
    expect((await page.request.post("/api/strava/webhook", { data: { owner_id: 1, object_type: "activity", object_id: 5, aspect_type: "create", event_time: 1 } })).ok()).toBeTruthy();

    // Deleted on Strava → removed from Point & Eat.
    mock.deleted.add("9002");
    await webhook(page, { object_type: "activity", object_id: 9002, aspect_type: "delete" });
    await expect.poll(async () => (await stravaRows(page)).map((w) => w.external_id), { timeout: 15_000 }).toEqual(["9001"]);
  });

  test("privacy setting and disconnect (revokes and deletes Strava data)", async ({ page }) => {
    await signIn(page, "dad@fuel.test");
    await page.goto("/profile/integrations/strava");
    await expect(page.getByText("Strava data, and anything calculated from it, is never shared with AI features")).toBeVisible();
    // Coach context never mentions Strava workouts (Strava API agreement §5.3).
    const before = mock.deauthorized;
    await page.getByRole("button", { name: "Disconnect Strava" }).click();
    await page.getByRole("button", { name: "Disconnect and delete Strava data" }).click();
    await page.waitForURL(/\/profile\/integrations$/);
    expect(mock.deauthorized).toBe(before + 1);
    expect(await stravaRows(page)).toHaveLength(0);
    const st = await (await page.request.get("/api/health/status")).json();
    expect(st.integrations.find((i: { provider: string }) => i.provider === "strava").status).toBe("disconnected");
    // The Strava primary source falls back to workout-based tracking.
    expect(st.settings.at(-1)).toMatchObject({ primary_source: "manual" });
  });

  test("athlete revoking Point & Eat inside Strava deletes everything", async ({ page }) => {
    await signIn(page, "dad@fuel.test");
    await page.goto("/profile/integrations/strava");
    await page.getByRole("button", { name: "Connect with Strava" }).click();
    await expect(page.getByTestId("strava-connected")).toBeVisible();
    await expect.poll(async () => (await stravaRows(page)).length, { timeout: 20_000 }).toBeGreaterThan(0);
    await webhook(page, { object_type: "athlete", object_id: ATHLETE, aspect_type: "update", updates: { authorized: "false" } });
    await expect.poll(async () => (await stravaRows(page)).length, { timeout: 15_000 }).toBe(0);
    const st = await (await page.request.get("/api/health/status")).json();
    expect(st.integrations.find((i: { provider: string }) => i.provider === "strava").status).toBe("disconnected");
  });
});

test("the privacy policy is public and covers Strava data, consent and deletion", async ({ browser }) => {
  const ctx = await browser.newContext(); // signed out
  const page = await ctx.newPage();
  await page.goto("/privacy");
  await expect(page).toHaveURL(/\/privacy$/);
  await expect(page.getByRole("heading", { name: "Privacy policy" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Strava" })).toBeVisible();
  await expect(page.getByText(/do not send Strava data, or anything calculated from it, to any AI service/)).toBeVisible();
  await expect(page.getByText("at most 7 days").first()).toBeVisible();
  await page.goto("/login");
  await expect(page.getByRole("link", { name: "Privacy policy" })).toHaveAttribute("href", "/privacy");
  await expect(page.getByRole("link", { name: "Support" })).toHaveAttribute("href", "/support");
  // The Support URL given to Strava works without signing in.
  await page.goto("/support");
  await expect(page).toHaveURL(/\/support$/);
  await expect(page.getByRole("heading", { name: "Support" })).toBeVisible();
  await expect(page.getByText("Point & Eat then deletes all of your Strava data right away")).toBeVisible();
  await ctx.close();
});
