import { expect, test, type Page } from "@playwright/test";

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("testpass123");
  await page.getByRole("button", { name: "Sign in" }).click();
  const bad = page.getByText("Incorrect email or password.");
  await Promise.race([page.waitForURL((u) => !u.pathname.startsWith("/login")), bad.waitFor()]);
  if (await bad.isVisible().catch(() => false)) {
    await page.goto("/signup");
    await page.getByLabel("First name").fill(email.split("@")[0]);
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill("testpass123");
    await page.getByTestId("signup-agree").check();
    await page.getByRole("button", { name: "Create free account" }).click();
    await page.waitForURL((u) => !u.pathname.startsWith("/signup"));
  }
  const skip = page.getByRole("button", { name: "Skip" });
  if (await skip.isVisible({ timeout: 3000 }).catch(() => false)) {
    await skip.click();
    await page.getByRole("button", { name: "Start using Point & Eat" }).click();
    await page.waitForURL((u) => !u.pathname.startsWith("/onboarding"));
  }
}

const CODE = "3017620422003";

test("Open Food Facts is credited wherever its data is shown, and only there", async ({ page }) => {
  await page.route("**/api/foods/barcode?*", (r) =>
    r.fulfill({
      json: {
        product: {
          source: "off",
          id: CODE,
          name: "Hazelnut spread",
          brand: "Test brand",
          dataType: "Open Food Facts",
          per100g: { calories: 539, protein_g: 6.3, carbs_g: 57.5, fat_g: 30.9 },
          serving: { quantity: 1, unit: "serving", grams: 15, text: "15 g" },
        },
      },
    }),
  );
  await signIn(page, "offcredit@fuel.test");
  const credit = page.getByTestId("off-credit");
  const productLink = credit.first().getByRole("link", { name: "Open Food Facts" });

  // Nothing from Open Food Facts yet: no credit on the feed.
  await page.goto("/");
  await expect(page.getByText("Nothing logged yet")).toBeVisible();
  await expect(credit).toHaveCount(0);

  await page.goto("/log/barcode");
  await expect(credit).toBeVisible();
  await page.getByLabel("Barcode number").fill(CODE);
  await page.getByRole("button", { name: "Look up" }).click();
  await expect(page.getByText("Hazelnut spread")).toBeVisible();
  await expect(productLink).toHaveAttribute("href", new RegExp(`/product/${CODE}$`));
  await page.getByRole("button", { name: "Log food" }).click();

  await page.waitForURL(/\/meal\//);
  await expect(productLink).toHaveAttribute("href", new RegExp(`/product/${CODE}$`));
  await expect(credit.getByRole("link", { name: "ODbL" })).toBeVisible();
  if (process.env.SHOT_DIR) {
    await credit.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${process.env.SHOT_DIR}/meal.png` });
  }

  await page.goto("/");
  await expect(page.getByTestId("feed-entry")).toHaveCount(1);
  await expect(credit).toBeVisible();
  if (process.env.SHOT_DIR) {
    await credit.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${process.env.SHOT_DIR}/feed.png` });
  }

  await page.goto("/log/favorites?tab=recent");
  await expect(credit).toBeVisible();

  const csv = await (await page.request.get("/api/export?type=ingredients")).text();
  expect(csv).toContain(`/product/${CODE}`);
});
