import fs from "node:fs";
import { expect, test, type Page } from "@playwright/test";

/**
 * Strava's API Policy lets Point & Eat keep Strava data (and the activity bonus derived
 * from it) for 7 days. Past that, a day whose activity source was Strava must
 * not flip to "over your goal": it's shown as not judged. Runs on the local stack.
 */
const PASSWORD = "testpass123";
const TZ = "America/Chicago";
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: TZ });
const addDays = (d: string, n: number) => new Date(Date.parse(d + "T12:00:00Z") + n * 86_400_000).toISOString().slice(0, 10);

// Local test stack only: the service key from .env.e2e (never a real key).
const env = Object.fromEntries(
  fs
    .readFileSync(".env.e2e", "utf8")
    .split("\n")
    .filter((l) => l.includes("=") && !l.trim().startsWith("#"))
    .map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim()]),
);
const restUrl = `http://127.0.0.1:${process.env.FUEL_STACK_PORT ?? 54321}/rest/v1`;
const service = { apikey: env.SUPABASE_SECRET_KEY, Authorization: `Bearer ${env.SUPABASE_SECRET_KEY}`, "Content-Type": "application/json", Prefer: "return=minimal" };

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

const meal = (date: string, calories: number) => ({
  client_request_id: crypto.randomUUID(),
  name: "Big dinner",
  local_date: date,
  method: "manual",
  ingredients: [{ name: "Big dinner", quantity: 1, unit: "serving", grams: null, calories, protein_g: 100, carbs_g: 400, fat_g: 120, fiber_g: 20, sugar_g: 30, sat_fat_g: 30, sodium_mg: 2000, cholesterol_mg: 100, source: "user" }],
});

test("past Strava days aren't judged as over the goal once their activity bonus has expired", async ({ page }) => {
  await signIn(page, "ivy@fuel.test");
  const me = await (await page.request.get("/api/me")).json();
  const base = me.goals.at(-1).calories as number;
  const old = addDays(today(), -12);
  const recent = addDays(today(), -2);

  // Strava has been the activity source for a month.
  const r = await page.request.post(`${restUrl}/activity_settings`, {
    headers: service,
    data: { user_id: me.profile.id, effective_from: addDays(today(), -30), primary_source: "strava", mode: "wearable", eat_back_pct: 75 },
  });
  expect(r.ok(), await r.text()).toBeTruthy();

  // Way over the base goal on both days, with no activity Point & Eat can still see.
  for (const d of [old, recent]) expect((await page.request.post("/api/entries", { data: meal(d, base + 900) })).ok()).toBeTruthy();

  const ach = (await (await page.request.get(`/api/achievements?from=${old}&to=${recent}`)).json()).days;
  expect(ach[old]).toBe("unjudged"); // the bonus that may have covered it is gone
  expect(ach[recent]).toBe("missed"); // within 7 days: judged normally

  // Home, viewing the old day: neutral wording and an explanation, no "over target" warning.
  await page.evaluate((d) => sessionStorage.setItem("fuel-selected-date", d), old);
  await page.goto("/");
  await expect(page.getByTestId("activity-expired")).toBeVisible();
  await expect(page.getByText("Over base goal · activity bonus expired")).toBeVisible();
  await page.getByTestId("activity-expired").click();
  await expect(page.getByTestId("activity-bonus-sheet")).toContainText("Activity bonus expired");
  await expect(page.getByTestId("activity-bonus-sheet")).toContainText("only lets apps keep its data for 7 days");
});
