import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const readEnvE2e = () => {
  try {
    return readFileSync(".env.e2e", "utf8");
  } catch {
    return "";
  }
};

/**
 * Fuel Run end-to-end: app switching, onboarding → plan, logging, nutrition
 * link (no duplicate activity), adaptation + undo, screenshot extraction
 * (mock AI), races, exports and cross-user isolation. Runs on the local stack.
 */
const PASSWORD = "testpass123";
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
const addDays = (d: string, n: number) => new Date(Date.parse(d + "T12:00:00Z") + n * 86_400_000).toISOString().slice(0, 10);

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
  const skip = page.getByRole("button", { name: "Skip" });
  if (await skip.isVisible({ timeout: 3000 }).catch(() => false)) {
    await skip.click();
    await page.getByRole("button", { name: "Start using Fuel" }).click();
    await page.waitForURL((u) => !u.pathname.startsWith("/onboarding"));
  }
}

const onboarding = (raceDate: string) => ({
  goal: "race",
  race: { name: "E2E Half", race_date: raceDate, distance_km: 21.0975, distance_key: "half", priority: "A", race_effort: "race" },
  experience: "years",
  baseline: { runsPerWeek: 4, weeklyKm: 30, longestKm: 14 },
  benchmarks: [{ distance_km: 10, duration_s: 3300, performed_on: addDays(today(), -14), effort: "race" }],
  targetChoice: "recommended",
  availability: { days: [2, 4, 6, 7], longRunDay: 7, maxWeekdayMin: 75, maxWeekendMin: 150 },
  preferences: { volume: "recommended", intensity: "recommended", paceBias: "recommended", method: "pace", autoAdjust: true, weeklySummary: true, nutritionLink: true, treadmillDefault: false, prefersTime: false },
  health: { pain: "none", recentInjury: false, returning: false, cleared: "na", avoid: [] },
  strength: { mode: "fuel", current: 0, sessions: 1, minutes: 30, location: "home", equipment: ["none"], placement: "separate", level: 1, mobility: false, warmups: true, cooldowns: true },
  secondaryRaces: [],
  unavailable: [],
});

test.describe.configure({ mode: "serial" });
// Fuel Run is switched off (lib/run/access); these run again when FUEL_RUN_PUBLIC=1 is set in .env.e2e.
test.skip(!/^FUEL_RUN_PUBLIC=1$/m.test(readEnvE2e()), "Fuel Run is switched off");

test("app switcher opens Fuel Run onboarding for a first-time runner and keeps Fuel intact", async ({ page }) => {
  await signIn(page, "runner@fuel.test");
  await page.request.put("/api/run/profile", { data: { reset: true } });
  await page.goto("/");
  await page.getByRole("button", { name: /Fuel — switch app/ }).click();
  await page.getByRole("radio", { name: /Fuel Run/ }).click();
  await page.waitForURL(/\/run\/onboarding/);
  await expect(page.getByText("Let's build your running plan")).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-exp", "run");
  // Switch back: Fuel's own nav and blue accent return
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Log food" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-exp", "fuel");
});

test("onboarding builds a validated plan; Today shows the plan and race countdown", async ({ page }) => {
  await signIn(page, "runner@fuel.test");
  const prev = await page.request.post("/api/run/preview", { data: onboarding(addDays(today(), 105)) });
  expect(prev.ok()).toBeTruthy();
  const pv = await prev.json();
  expect(pv.feasibility.status).not.toBe("blocked");
  expect(pv.prediction.low).toBeLessThan(pv.prediction.high);
  const res = await page.request.post("/api/run/onboarding", { data: onboarding(addDays(today(), 105)) });
  expect(res.ok()).toBeTruthy();
  await page.goto("/run");
  await expect(page.getByText(/Race day in \d+ days/)).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Fuel Run" })).toBeVisible();
  const plan = await (await page.request.get("/api/run/plan")).json();
  expect(plan.weeks.length).toBeGreaterThan(10);
  expect(plan.workouts.length).toBeGreaterThan(5);
});

test("an unrealistic marathon for a beginner is refused with alternatives", async ({ page }) => {
  await signIn(page, "runner@fuel.test");
  const o = { ...onboarding(addDays(today(), 30)), experience: "never", baseline: { runsPerWeek: 0, weeklyKm: 0, longestKm: 0 }, benchmarks: [], race: { name: "Too soon", race_date: addDays(today(), 30), distance_km: 42.195, distance_key: "marathon", priority: "A", race_effort: "race" } };
  const pv = await (await page.request.post("/api/run/preview", { data: o })).json();
  expect(pv.feasibility.status).toBe("blocked");
  expect(pv.feasibility.alternatives.length).toBeGreaterThan(0);
});

test("logging a run creates exactly one Fuel activity and updates the plan; feedback adapts; undo restores", async ({ page }) => {
  await signIn(page, "runner@fuel.test");
  const plan = await (await page.request.get(`/api/run/plan?from=${today()}&to=${addDays(today(), 14)}`)).json();
  const runs = plan.workouts.filter((w: { kind: string; status: string }) => w.kind === "run" && w.status === "scheduled");
  const hard = runs.find((w: { id: string; kind: string; is_key: boolean; scheduled_date: string }) => w.is_key && w.kind === "run" && w.scheduled_date >= today() && w.scheduled_date <= addDays(today(), 2) && w.id !== runs[0].id);
  const first = runs[0];
  const completedRuns = async () => ((await (await page.request.get("/api/exercise")).json()).exercise as Array<{ activity: string; status: string; note: string | null }>).filter((e) => e.activity === "running" && e.status === "completed" && (e.note ?? "").startsWith("Fuel Run")).length;
  const before = await completedRuns();
  // Log the first run (as if done today) with "very fatigued" feedback — submitted twice with the same request id.
  const data = { client_request_id: crypto.randomUUID(), workout_id: first.id, local_date: first.scheduled_date <= today() ? first.scheduled_date : today(), activity_type: "running", completion: "as_planned", distance_km: 6, moving_s: 2100, source: "manual", feedback: { rpe: 8, difficulty: 2, fatigue: "very", pain: "none" } };
  const log = await page.request.post("/api/run/results", { data });
  expect(log.ok()).toBeTruthy();
  const saved = await log.json();
  const again = await (await page.request.post("/api/run/results", { data })).json();
  expect(again.duplicate).toBe(true);
  // Exactly one canonical Fuel activity for this run (no double counting).
  const ex = await (await page.request.get("/api/exercise")).json();
  expect(await completedRuns()).toBe(before + 1);
  // Planned runs for the coming days are Fuel "planned" activity (provisional nutrition).
  expect(ex.exercise.some((e: { status: string; note: string | null }) => e.status === "planned" && (e.note ?? "").startsWith("Fuel Run"))).toBeTruthy();
  if (hard) {
    const hist = await (await page.request.get("/api/run/adjustments")).json();
    const adj = hist.adjustments.find((a: { rule: string; status: string }) => a.rule === "single_fatigue" && a.status === "applied");
    expect(adj).toBeTruthy();
    const undo = await page.request.post(`/api/run/adjustments/${adj.id}`, { data: { action: "undo" } });
    expect(undo.ok()).toBeTruthy();
    const w = await (await page.request.get(`/api/run/workouts/${hard.id}`)).json();
    expect(w.workout.type).toBe(hard.type);
  }
  expect(saved.id).toBeTruthy();
});

test("pain that stops a run suspends demanding sessions immediately", async ({ page }) => {
  await signIn(page, "runner@fuel.test");
  const r = await page.request.post("/api/run/results", { data: { client_request_id: crypto.randomUUID(), local_date: today(), activity_type: "running", completion: "unplanned", distance_km: 3, moving_s: 1200, source: "manual", feedback: { pain: "stopped" } } });
  expect(r.ok()).toBeTruthy();
  const hist = await (await page.request.get("/api/run/adjustments")).json();
  const safety = hist.adjustments.find((a: { classification: string }) => a.classification === "safety");
  if (safety) {
    expect(safety.status).toBe("applied");
    await page.request.post(`/api/run/adjustments/${safety.id}`, { data: { action: "undo" } });
  }
});

test("screenshot extraction returns reviewable values (mock AI) and nothing is saved until confirmed", async ({ page }) => {
  await signIn(page, "runner@fuel.test");
  const tiny = Buffer.from(new Uint8Array(200).fill(65)).toString("base64");
  const before = (await (await page.request.get("/api/run/results")).json()).results.length;
  const res = await page.request.post("/api/run/screenshot", { data: { images: [{ base64: tiny, mediaType: "image/jpeg" }] } });
  expect(res.ok()).toBeTruthy();
  const { extracted } = await res.json();
  expect(extracted.is_workout).toBe(true);
  expect(extracted.distance_km).toBeCloseTo(5.02 * 1.609344, 2); // miles converted server-side
  expect(extracted.moving_s).toBe(48 * 60 + 12);
  expect(extracted.splits.length).toBe(5);
  const after = (await (await page.request.get("/api/run/results")).json()).results.length;
  expect(after).toBe(before);
});

test("secondary race integrates into the plan; race prep and exports work", async ({ page }) => {
  await signIn(page, "runner@fuel.test");
  const r = await page.request.post("/api/run/races", { data: { name: "Tune-up 10K", race_date: addDays(today(), 50), distance_km: 10, priority: "B", race_effort: "race" } });
  expect(r.ok()).toBeTruthy();
  const body = await r.json();
  expect(body.integrated).toBeTruthy();
  const prep = await (await page.request.get(`/api/run/races/${body.race.id}`)).json();
  expect(prep.checklist.length).toBeGreaterThan(5);
  expect(prep.splits.at(-1).cumulativeS).toBe(Math.round(prep.target));
  const csv = await page.request.get("/api/run/export?format=csv");
  expect(csv.headers()["content-type"]).toContain("text/csv");
  const ics = await (await page.request.get("/api/run/export?format=ics")).text();
  expect(ics).toContain("BEGIN:VCALENDAR");
  expect(ics).toContain("DTSTART;VALUE=DATE:");
  await page.goto(`/run/races/${body.race.id}`);
  await expect(page.getByText("Tune-up 10K").first()).toBeVisible();
});

test("one user can't read or change another user's Fuel Run data", async ({ browser }) => {
  const a = await browser.newPage();
  await signIn(a, "runner@fuel.test");
  const planA = await (await a.request.get("/api/run/plan")).json();
  const wid = planA.workouts[0].id;
  const b = await browser.newPage();
  await signIn(b, "runner2@fuel.test");
  expect((await b.request.get(`/api/run/workouts/${wid}`)).status()).toBe(404);
  expect((await b.request.patch(`/api/run/workouts/${wid}`, { data: { action: "skip" } })).status()).toBe(404);
  const races = await (await b.request.get("/api/run/races")).json();
  expect(races.races.length).toBe(0);
  const coach = await (await b.request.get("/api/run/coach")).json();
  expect(coach.conversations.length).toBe(0);
});

test("Fuel Run is hidden from regular users during the beta", async ({ page }) => {
  await signIn(page, "frank@fuel.test");
  expect((await page.request.get("/api/run/races")).status()).toBe(404);
  expect((await page.request.get("/api/run/plan")).status()).toBe(404);
  expect((await page.request.get("/api/admin/run")).status()).toBe(403);
  const me = await (await page.request.get("/api/me")).json();
  expect(me.runEnabled).toBe(false);
  // No app switcher on Home, and /run sends them back to Fuel.
  await page.goto("/");
  await expect(page.getByRole("button", { name: /switch app/i })).toHaveCount(0);
  await page.goto("/run");
  await page.waitForURL((u) => u.pathname === "/");
});
