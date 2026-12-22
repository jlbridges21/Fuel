import { expect, test, type Page } from "@playwright/test";
import { mailCode, PASSWORD, test as stack, uniq } from "./ios-helpers";

/** 6-digit email codes on the website (the iPhone app uses the same screens). */

async function signUp(page: Page, email: string) {
  await page.goto("/signup");
  await page.getByLabel("First name").fill("Cody");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByTestId("signup-agree").check();
  await page.getByRole("button", { name: "Create free account" }).click();
  await expect(page.getByText("Enter your code")).toBeVisible();
}
const field = (page: Page) => page.getByLabel("6-digit code");

test("sign up: wrong code, then the right one pasted from the email", async ({ page }) => {
  const email = uniq("cody");
  await signUp(page, email);
  await expect(field(page)).toHaveAttribute("autocomplete", "one-time-code");
  await expect(field(page)).toHaveAttribute("inputmode", "numeric");
  const code = await mailCode("signup", email);
  await field(page).fill(code === "111111" ? "222222" : "111111");
  await expect(page.getByRole("alert").filter({ hasText: "isn't right" })).toBeVisible();
  await field(page).fill(`Your code is ${code.slice(0, 3)} ${code.slice(3)}`);
  await page.waitForURL(/onboarding|\/$/);
});

test("expired codes say so, and a new one can be sent after the wait", async ({ page }) => {
  await page.clock.install();
  const email = uniq("exie");
  await signUp(page, email);
  const old = await mailCode("signup", email);
  await expect(page.getByRole("button", { name: /New code in/ })).toBeDisabled();
  await stack(`expire-code?kind=signup&email=${encodeURIComponent(email)}`);
  await page.clock.fastForward(61 * 60_000);
  await field(page).fill(old);
  await expect(page.getByRole("alert").filter({ hasText: "has expired" })).toBeVisible();
  await page.getByRole("button", { name: "Send a new code" }).click();
  await expect(page.getByText("New code sent")).toBeVisible();
  await expect(page.getByRole("button", { name: /New code in/ })).toBeDisabled();
  await field(page).fill(await mailCode("signup", email));
  await page.waitForURL(/onboarding|\/$/);
});

test("forgot password: code, new password, and the old one stops working", async ({ page }) => {
  const email = uniq("rae");
  await signUp(page, email);
  await field(page).fill(await mailCode("signup", email));
  await page.waitForURL(/onboarding|\/$/);
  await page.goto("about:blank"); // so nothing on the open page redirects while cookies go
  await page.context().clearCookies();

  await page.goto("/forgot-password");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Send code" }).click();
  await field(page).fill(await mailCode("recovery", email));
  await page.waitForURL(/reset-password/);
  await page.getByLabel("New password").fill("another-pass-9");
  await page.getByLabel("Confirm password").fill("another-pass-9");
  await page.getByRole("button", { name: "Save password" }).click();
  await page.waitForURL(/onboarding|\/$/);
  await page.goto("about:blank");
  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Incorrect email or password.")).toBeVisible();
});

test("asking for a reset doesn't reveal whether an account exists", async ({ page }) => {
  await page.goto("/forgot-password");
  await page.getByLabel("Email").fill(uniq("nobody"));
  await page.getByRole("button", { name: "Send code" }).click();
  await expect(page.getByText(/has an account, we emailed it/)).toBeVisible();
});
