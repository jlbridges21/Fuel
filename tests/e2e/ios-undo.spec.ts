import { expect, test, type Locator, type Page } from "@playwright/test";
import { food, PASSWORD, person, rows } from "./ios-helpers";

/** Swipe to delete, then Undo: the very same row comes back, for everything that can be swiped away. */
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });

async function signedIn(page: Page) {
  const p = await person("Uma");
  await rows(`profiles?id=eq.${p.id}`, { method: "PATCH", body: JSON.stringify({ onboarding_completed: true, timezone: "America/Chicago" }) });
  await page.goto("/login");
  await page.getByLabel("Email").fill(p.email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByText("Calories remaining").or(page.getByText("Set your daily targets"))).toBeVisible();
  return p;
}
async function swipeAway(page: Page, row: Locator) {
  await row.scrollIntoViewIfNeeded();
  const b = (await row.boundingBox())!;
  const y = b.y + b.height / 2;
  await page.mouse.move(b.x + b.width - 60, y);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width - 160, y, { steps: 4 });
  await page.mouse.move(b.x + 8, y, { steps: 6 });
  await page.mouse.up();
}
/** Meals are kept on the server, marked deleted; the rest are really removed. */
const live = async (table: string, id: string) => (await rows(`${table}?id=eq.${id}`)).filter((r) => !r.deleted_at).length;

async function deleteAndUndo(page: Page, table: string, id: string, row: Locator) {
  const before = await rows(`${table}?id=eq.${id}`);
  await swipeAway(page, row);
  await expect.poll(() => live(table, id)).toBe(0);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(() => live(table, id)).toBe(1);
  const [{ updated_at: _a, ...after }] = await rows(`${table}?id=eq.${id}`);
  const [{ updated_at: _b, ...was }] = before;
  expect(after).toEqual(was);
  await expect(row).toBeVisible();
}

test("swipe to delete and Undo: meal, water, weight, workout and favorite", async ({ page }) => {
  const p = await signedIn(page);
  const post = async (path: string, data: unknown) => {
    const r = await page.request.post(path, { data });
    expect(r.ok(), `${path}: ${await r.text()}`).toBe(true);
  };
  const day = today();
  await post("/api/entries", { ...food("Undo soup", 240), local_date: day });
  await post("/api/water", { client_request_id: crypto.randomUUID(), amount_ml: 300, local_date: day });
  await post("/api/weight", { weight_kg: 80.3, local_date: day, note: "before breakfast" });
  await post("/api/exercise", { activity: "running", duration_min: 31, distance_km: 5, calories: 333, local_date: day });
  await post("/api/favorites", { name: "Undo oats", ingredients: food("Undo oats", 310).ingredients });
  const id = async (table: string) => (await rows<{ id: string }>(`${table}?user_id=eq.${p.id}&select=id`))[0].id;

  await page.goto("/");
  await deleteAndUndo(page, "food_entries", await id("food_entries"), page.getByTestId("feed-entry").filter({ hasText: "Undo soup" }));
  await expect(page.getByRole("button", { name: "Undo", exact: true })).toBeHidden();
  await deleteAndUndo(page, "exercise_entries", await id("exercise_entries"), page.getByTestId("activity-row").first());
  await expect(page.getByRole("button", { name: "Undo", exact: true })).toBeHidden();

  // In a sheet: Undo sits above it, and using it must not close it.
  await page.getByRole("button", { name: "Water details" }).click();
  const sheet = page.getByRole("dialog", { name: "Water" });
  await deleteAndUndo(page, "water_entries", await id("water_entries"), sheet.getByRole("button", { name: "10 fl oz" }).locator(".."));
  await expect(sheet).toBeVisible();

  await page.goto("/progress?tab=weight");
  await page.getByRole("button", { name: "Weight", exact: true }).or(page.getByRole("radio", { name: "Weight", exact: true })).first().click();
  await deleteAndUndo(page, "weight_entries", await id("weight_entries"), page.getByRole("button", { name: /before breakfast/ }));

  await page.goto("/log/favorites");
  await deleteAndUndo(page, "favorite_foods", await id("favorite_foods"), page.getByTestId("favorite-row").filter({ hasText: "Undo oats" }));
});
