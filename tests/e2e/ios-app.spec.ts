import { expect, test as base, type Page } from "@playwright/test";
import { ANON, APP, mailCode, PASSWORD, person, rows, STACK, test as stack, uniq } from "./ios-helpers";

/**
 * The iPhone app's real pages (ios-web/), opened in a browser. The native parts
 * are stand-ins kept here in Node, so they survive a "relaunch" (page reload)
 * the way the Keychain and app files do. Swift itself is checked in the Simulator.
 */
const PHONE = "http://localhost:3200";

interface Phone {
  keychain: Map<string, string>;
  files: Map<string, string>;
  apple: { sub: string; email: string; givenName: string | null; familyName: string | null; private?: boolean } | "cancel";
  /** The App Store and RevenueCat on this phone: what buying does, and what is on sale. */
  store: { buy: (userId: string) => Promise<string | void>; restore: (userId: string) => Promise<string | boolean>; plans: Record<string, unknown>[] | string };
}
const PLANS = [
  { id: "$rc_monthly", product: "com.pointandeat.app.monthly", plan: "monthly", price: "£6.99", perMonth: null },
  { id: "$rc_annual", product: "com.pointandeat.app.annual", plan: "annual", price: "£39.99", perMonth: "£3.33" },
];
const test = base.extend<{ phone: Phone }>({
  phone: [async ({ page }, use) => {
    const phone: Phone = { keychain: new Map(), files: new Map(), apple: "cancel", store: { buy: async () => "canceled", restore: async () => false, plans: PLANS } };
    await page.exposeFunction("__native", async (plugin: string, method: string, o: { key: string; value: string; user: string; name: string; nonce: string; userId: string }) => {
      const id = `${o.user}/${o.name}`;
      if (plugin === "PointEatSecure") {
        if (method === "get") return { value: phone.keychain.get(o.key) ?? null };
        if (method === "set") phone.keychain.set(o.key, o.value);
        if (method === "remove") phone.keychain.delete(o.key);
      } else if (plugin === "PointEatStore") {
        if (method === "read") return { value: phone.files.get(id) ?? null };
        if (method === "write") phone.files.set(id, o.value);
        if (method === "remove") phone.files.delete(id);
        if (method === "eraseUser") for (const k of [...phone.files.keys()]) if (k.startsWith(`${o.user}/`)) phone.files.delete(k);
      } else if (plugin === "PointEatApple") {
        if (phone.apple === "cancel") return { error: "canceled" };
        const a = phone.apple;
        const { body } = await stack(`apple-identity?sub=${a.sub}&email=${encodeURIComponent(a.email)}&nonce=${o.nonce}${a.private ? "&private=1" : ""}`);
        const name = { givenName: a.givenName, familyName: a.familyName };
        a.givenName = a.familyName = null; // Apple sends the name only the first time
        return { identityToken: body.identityToken, authorizationCode: `code-${a.sub}`, user: a.sub, ...name };
      } else if (plugin === "PointEatPurchases") {
        const answer = (r: string | void | boolean) => (typeof r === "string" ? { error: r } : { found: r });
        if (method === "setUser") return { ready: true };
        if (method === "plans") return typeof phone.store.plans === "string" ? { error: phone.store.plans } : { plans: phone.store.plans, next: null };
        if (method === "purchase") return answer(await phone.store.buy(o.userId));
        if (method === "restore") return answer(await phone.store.restore(o.userId));
      }
      return {};
    });
    await page.addInitScript(
      ([apiUrl, supabaseUrl, supabaseKey]) => {
        const w = window as unknown as Record<string, unknown> & { __native: (p: string, m: string, o: unknown) => Promise<{ error?: string }> };
        w.__PE_CONFIG__ = { apiUrl, supabaseUrl, supabaseKey, sentryDsn: "", configuration: "Debug", version: "1.0.0", build: "1", pushEnvironment: "sandbox" };
        const plugin = (name: string, methods: string[]) =>
          Object.fromEntries(
            methods.map((m) => [
              m,
              async (o: unknown) => {
                const r = await w.__native(name, m, o ?? {});
                if (r?.error) throw Object.assign(new Error(r.error), { code: r.error });
                return r;
              },
            ]),
          );
        w.__PE_TEST_PLUGINS__ = {
          PointEatSecure: plugin("PointEatSecure", ["get", "set", "remove"]),
          PointEatStore: plugin("PointEatStore", ["read", "write", "remove", "eraseUser"]),
          PointEatApple: plugin("PointEatApple", ["signIn"]),
          PointEatPurchases: plugin("PointEatPurchases", ["setUser", "plans", "purchase", "resend", "restore", "manage", "addListener"]),
        };
      },
      [APP, STACK, ANON],
    );
    await use(phone);
  }, { auto: true }],
});

const finishOnboarding = async (page: Page) => {
  await page.waitForURL(/onboarding/);
  await page.getByRole("button", { name: "Skip" }).click();
  await page.getByRole("button", { name: "Start using Point & Eat" }).click();
  await expect(page.getByText("Calories remaining")).toBeVisible();
};
async function signUp(page: Page, name: string) {
  const email = uniq(name);
  await page.goto(`${PHONE}/signup`);
  await page.getByLabel("First name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByTestId("signup-agree").check();
  await page.getByRole("button", { name: "Create free account" }).click();
  await page.getByLabel("6-digit code").fill(await mailCode("signup", email));
  await finishOnboarding(page);
  return email;
}
/** The first try can wait for the one-second save of the saved copy. */
const saved = (phone: Phone, name: string, text: string) => expect.poll(() => [...phone.files].some(([k, v]) => k.endsWith(`/${name}`) && v.includes(text)), { timeout: 15_000 }).toBe(true);
/** Home's saved data, on its own. */
const savedDay = (phone: Phone) => {
  const raw = [...phone.files].find(([k]) => k.endsWith("/cache"))?.[1] ?? '{"state":{"queries":[]}}';
  return JSON.stringify((JSON.parse(raw).state.queries as { queryKey: string[] }[]).filter((q) => q.queryKey[0] === "day"));
};
async function logByHand(page: Page, name: string, calories: string) {
  await page.getByLabel("Food or meal name").fill(name);
  await page.getByLabel("Calories").fill(calories);
  await page.getByRole("button", { name: "Log food" }).click();
}

test("sign up in the app: the session lives only in the Keychain, and requests use a token", async ({ page, phone, context }) => {
  const apiCalls: { auth?: string; cookie?: string }[] = [];
  page.on("request", (r) => r.url().startsWith(`${APP}/api/`) && r.method() !== "OPTIONS" && apiCalls.push({ auth: r.headers().authorization, cookie: r.headers().cookie }));
  await signUp(page, "Iris");
  expect(phone.keychain.has("session")).toBe(true);
  const web = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie]));
  expect(web).not.toMatch(/eyJ|refresh_token/);
  expect(await context.cookies()).toEqual([]);
  expect(apiCalls.some((c) => c.auth?.startsWith("Bearer "))).toBe(true);
  expect(apiCalls.every((c) => !c.cookie)).toBe(true);
  // Reopening goes straight to Home.
  await page.goto(PHONE);
  await expect(page.getByText("Calories remaining")).toBeVisible();
});

test("an expired sign-in renews itself without signing anyone out", async ({ page, phone }) => {
  await signUp(page, "Remy");
  const before = JSON.parse(phone.keychain.get("session")!).access_token;
  await stack("expire-sessions");
  await page.goto(`${PHONE}/progress`);
  await expect(page.getByRole("heading", { name: "Progress" })).toBeVisible();
  await expect.poll(() => JSON.parse(phone.keychain.get("session") ?? "{}").access_token).not.toBe(before);
  await page.goto(PHONE);
  await expect(page.getByText("Calories remaining")).toBeVisible();
});

test("opens offline with saved data, keeps new food, and sends it once", async ({ page, phone }) => {
  const email = await signUp(page, "Otto");
  await saved(phone, "cache", '"day"');
  // Opened straight on another page, as a notification does: Home isn't on screen when food is logged.
  await page.goto(`${PHONE}/log/manual`);
  await logByHand(page, "Pear", "100");
  await expect(page.getByTestId("meal-calories")).toHaveText("100");
  await expect.poll(() => savedDay(phone), { timeout: 15_000 }).toContain("Pear");

  const servers = new RegExp(`^(${APP}|${STACK})/`);
  await page.route(servers, (r) => r.abort("internetdisconnected"));
  await page.goto(PHONE);
  await expect(page.getByText("100 of")).toBeVisible();
  await expect(page.getByTestId("feed-entry").filter({ hasText: "Pear" })).toBeVisible();
  await page.goto(`${PHONE}/log/manual`);
  await logByHand(page, "Plum", "50");
  await expect(page.getByText(/Saved offline/)).toBeVisible();
  await saved(phone, "outbox", "Plum");

  await page.unroute(servers);
  await page.goto(PHONE);
  await expect(page.getByText("150 of")).toBeVisible({ timeout: 20_000 });
  await page.reload();
  await expect(page.getByText("150 of")).toBeVisible();
  const [{ id }] = await rows<{ id: string }>(`profiles?email=eq.${encodeURIComponent(email)}&select=id`);
  expect((await rows(`food_entries?user_id=eq.${id}&name=eq.Plum`)).length).toBe(1);
});

test("AI asks first; Not now leaves everything else working; allowing can be undone", async ({ page }) => {
  await signUp(page, "Nell");
  await page.goto(`${PHONE}/log/describe`);
  const ask = page.getByTestId("ai-consent");
  await expect(ask).toContainText("Anthropic");
  await expect(ask).toContainText("OpenAI");
  await ask.getByRole("button", { name: "Not now" }).click();
  await page.getByRole("link", { name: "Enter it yourself" }).click();
  await logByHand(page, "Fig", "40");
  await expect(page.getByTestId("meal-calories")).toHaveText("40");

  await page.goto(`${PHONE}/profile/privacy`);
  const sw = page.getByRole("switch", { name: "Use AI features" });
  await expect(sw).toHaveAttribute("aria-checked", "false");
  await sw.click();
  await page.getByRole("dialog").getByRole("button", { name: /Allow|Turn on/ }).click();
  await expect(sw).toHaveAttribute("aria-checked", "true");
  await sw.click();
  await expect(sw).toHaveAttribute("aria-checked", "false");
  await page.goto(`${PHONE}/log/describe`);
  await expect(page.getByTestId("ai-consent")).toBeVisible();
});

test("signing out erases what was saved on the phone", async ({ page, phone }) => {
  await signUp(page, "Sol");
  await saved(phone, "cache", "Sol");
  await page.goto(`${PHONE}/profile`);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
  expect([...phone.files.keys()]).toEqual([]);
  expect(phone.keychain.has("session")).toBe(false);
});

test("Sign in with Apple: cancel, hidden email, terms, name, and deletion with Apple", async ({ page, phone }) => {
  await page.goto(`${PHONE}/signup`);
  const button = page.getByRole("button", { name: /with Apple/ });
  await button.click(); // closes Apple's sheet
  await expect(button).toBeEnabled();
  await expect(page.locator("form").getByRole("alert")).toHaveCount(0);

  const sub = `apple-${Date.now()}`;
  const email = `${sub}@privaterelay.appleid.com`;
  phone.apple = { sub, email, givenName: "Ada", familyName: "Byrne", private: true };
  await button.click();
  const terms = page.getByTestId("terms-gate");
  await expect(terms).toContainText("You chose to hide your email");
  await expect(terms.getByLabel("First name")).toHaveValue(/^Ada/);
  await terms.getByRole("button", { name: "Continue" }).click();
  await expect(terms.getByRole("alert")).toContainText("18 or older");
  await terms.getByRole("checkbox").check();
  await terms.getByRole("button", { name: "Continue" }).click();
  await finishOnboarding(page);
  const [{ id }] = await rows<{ id: string }>(`profiles?email=eq.${encodeURIComponent(email)}&select=id`);
  expect(await rows(`user_consents?user_id=eq.${id}&kind=eq.terms&granted=is.true`)).toHaveLength(1);

  // Next time Apple sends no name; nothing is asked again.
  await page.goto(`${PHONE}/profile`);
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByRole("button", { name: /with Apple/ }).click();
  await expect(page.getByText(/, Ada/)).toBeVisible();

  await page.goto(`${PHONE}/profile/account`);
  await expect(page.getByPlaceholder("Current password")).toHaveCount(0);
  await page.getByRole("button", { name: "Delete my account" }).click();
  await expect(page.getByText("doesn't cancel a subscription")).toBeVisible();
  await expect(page.getByRole("link", { name: "Apple subscriptions" })).toHaveAttribute("href", "https://apps.apple.com/account/subscriptions");
  await page.getByPlaceholder(/DELETE/).fill("DELETE");
  const confirm = page.getByRole("dialog").getByRole("button", { name: /delete|Apple/i }).last();
  phone.apple = { ...phone.apple, sub: "someone-else" };
  await confirm.click();
  await expect(page.getByText(/doesn't match this one/)).toBeVisible();
  phone.apple = { ...phone.apple, sub };
  await confirm.click();
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
  expect(await rows(`profiles?id=eq.${id}`)).toEqual([]);
  expect((await stack("apple-log")).body.revoked.some((t: string) => t.includes(sub))).toBe(true);
  expect([...phone.files.keys()]).toEqual([]);
});

test("Apple with an email that already has an account opens that account", async ({ page, phone }) => {
  const email = await signUp(page, "Eve");
  await page.goto(`${PHONE}/profile`);
  await page.getByRole("button", { name: "Sign out" }).click();
  phone.apple = { sub: `apple-eve-${Date.now()}`, email, givenName: "Evelyn", familyName: null };
  await page.getByRole("button", { name: /with Apple/ }).click();
  await expect(page.getByText(/, Eve\b/)).toBeVisible();
  expect(await rows(`profiles?email=eq.${encodeURIComponent(email)}`)).toHaveLength(1);
});

test("website-only things aren't in the app", async ({ page }) => {
  await signUp(page, "Wes");
  for (const p of ["/profile", "/profile/help", "/profile/notifications", "/profile/integrations"]) {
    await page.goto(PHONE + p);
    await page.waitForLoadState("networkidle");
    await expect(page.locator("body"), p).not.toContainText(/Add to Home Screen|Install on iPhone|Administration|Support inbox/i);
  }
  for (const p of ["/admin", "/ops", "/profile/support"]) {
    await page.goto(PHONE + p); // no such page: the app opens Home instead
    await expect(page.getByText("Calories remaining"), p).toBeVisible();
  }
  expect(await page.evaluate(async () => (await navigator.serviceWorker?.getRegistrations())?.length ?? 0)).toBe(0);
});

test("Please update: required, recommended, and never when the check fails", async ({ page }) => {
  let answer: { status: number; body?: string } = { status: 200, body: JSON.stringify({ minVersion: "2.0.0", recommendedVersion: "", storeUrl: null }) };
  await page.route(`${APP}/api/app/version`, (r) => r.fulfill({ ...answer, headers: { "access-control-allow-origin": PHONE }, contentType: "application/json" }));
  await page.goto(`${PHONE}/login`);
  await expect(page.getByTestId("update-required")).toBeVisible();
  answer = { status: 200, body: JSON.stringify({ minVersion: "", recommendedVersion: "1.5.0" }) };
  await page.goto(`${PHONE}/login`);
  await expect(page.getByText("A new version is available.")).toBeVisible();
  await page.getByRole("button", { name: "Later" }).click();
  await expect(page.getByText("A new version is available.")).toHaveCount(0);
  for (const bad of [{ status: 500, body: "{}" }, { status: 200, body: "not json" }]) {
    answer = bad;
    await page.goto(`${PHONE}/login`);
    await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
    await page.waitForTimeout(500);
    await expect(page.getByTestId("update-required")).toHaveCount(0);
  }
});

test.describe("plans", () => {
  /** Someone who already has an account signs in to the app. Returns their id. */
  const enter = async (page: Page, name: string) => {
    const p = await person(name);
    await rows(`profiles?id=eq.${p.id}`, { method: "PATCH", body: JSON.stringify({ onboarding_completed: true }) });
    await page.goto(`${PHONE}/login`);
    await page.getByLabel("Email").fill(p.email);
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByText("0 cal eaten")).toBeVisible();
    return p.id;
  };
  const limit = (id: string, trial_scan_limit: number) => rows(`profiles?id=eq.${id}`, { method: "PATCH", body: JSON.stringify({ trial_scan_limit }) });

  test("shown when free scans run out, closes easily, and everything else keeps working", async ({ page }) => {
    const id = await enter(page, "Trial");
    await limit(id, 3);
    await page.reload();
    await expect(page.getByTestId("low-scans")).toContainText("3 free scans left");
    await page.getByRole("button", { name: "Hide" }).click();
    await page.reload();
    await expect(page.getByText("0 cal eaten")).toBeVisible();
    await expect(page.getByTestId("low-scans")).toHaveCount(0);
    await limit(id, 0);
    await page.reload();
    await page.getByRole("button", { name: "Log food" }).first().click();
    await expect(page.getByText("No free scans left")).toBeVisible();
    await page.getByRole("button", { name: "Describe", exact: true }).click();
    const sheet = page.getByTestId("paywall");
    // The App Store's own words for the price, the period, renewal, the limit, and the ways out.
    await expect(sheet).toContainText("£39.99 per year");
    await expect(sheet).toContainText("£6.99 per month");
    await expect(sheet).toContainText("renews automatically");
    await expect(sheet).toContainText("monthly limit");
    await expect(sheet).not.toContainText(/unlimited|\$|website/i);
    await expect(sheet.getByRole("link", { name: "Terms of Service" })).toHaveAttribute("href", "https://www.pointandeat.com/terms");
    await expect(sheet.getByRole("link", { name: "Privacy Policy" })).toHaveAttribute("href", "https://www.pointandeat.com/privacy");
    await page.getByRole("button", { name: "Close", exact: true }).click();
    await expect(sheet).toHaveCount(0);
    await page.goto(`${PHONE}/log/manual`);
    await logByHand(page, "Free lunch", "300");
    await expect(page.getByText("Free lunch").first()).toBeVisible();
  });

  test("buying: canceled, pending, someone else's, offline, then real", async ({ page, phone }) => {
    const id = await enter(page, "Shopper");
    await page.goto(`${PHONE}/profile/plan`);
    await expect(page.getByTestId("current-plan")).toContainText("50 of 50 free scans left");
    await page.getByRole("button", { name: "See plans" }).click();
    const buy = page.getByRole("button", { name: "Subscribe for £39.99 a year" });
    const notice = page.getByTestId("paywall-notice");
    await buy.click();
    await expect(buy).toBeEnabled();
    await expect(notice).toHaveCount(0);
    for (const [code, words] of [["pending", "Waiting for approval"], ["other_account", "different Point & Eat account"], ["offline", "Couldn't reach the App Store"], ["not_allowed", "turned off on this iPhone"]]) {
      phone.store.buy = async () => code;
      await buy.click();
      await expect(notice).toContainText(words);
    }
    phone.store.buy = async (user) => void (await stack(`revenuecat/set?user=${user}&plan=annual&days=365`));
    await buy.click();
    await expect(page.getByTestId("paywall")).toHaveCount(0);
    await expect(page.getByTestId("current-plan")).toContainText("Annual");
    await expect(page.getByTestId("current-plan")).toContainText("Renews on");
    await expect(page.getByRole("button", { name: "Manage Subscription" })).toBeVisible();
    // Canceled in Apple's settings.
    await stack(`revenuecat/set?user=${id}&plan=annual&days=365&canceled=1`);
    await page.getByRole("button", { name: "Manage Subscription" }).click();
    await expect(page.getByTestId("current-plan")).toContainText("Canceled. You have your plan until");
    // Over.
    await stack(`revenuecat/set?user=${id}&plan=annual&days=-3`);
    await stack(`revenuecat/webhook?type=EXPIRATION&user=${id}&plan=annual&days=-3`);
    await page.reload();
    await expect(page.getByTestId("current-plan")).toContainText("Your subscription ended on");
  });

  test("a payment our server can't confirm yet is never lost, even across restarts", async ({ page, phone }) => {
    await enter(page, "Patient");
    await page.goto(`${PHONE}/profile/plan`);
    await page.getByRole("button", { name: "See plans" }).click();
    phone.store.buy = async (user) => {
      await stack(`revenuecat/set?user=${user}&plan=monthly`);
      await stack("revenuecat/down?on=1");
    };
    await page.getByRole("button", { name: "Subscribe for £6.99 a month" }).click();
    await expect(page.getByTestId("paywall-notice")).toContainText("don't need to buy again", { timeout: 30_000 });
    await stack("revenuecat/down?on=0");
    await page.reload();
    await expect(page.getByTestId("current-plan")).toContainText("Monthly", { timeout: 15_000 });
  });

  test("restore: nothing, someone else's, found; and plans that can't be loaded", async ({ page, phone }) => {
    await enter(page, "Restorer");
    await page.goto(`${PHONE}/profile/plan`);
    const restore = page.getByRole("button", { name: "Restore Purchases" });
    await restore.click();
    await expect(page.getByText("No active subscription was found")).toBeVisible();
    phone.store.restore = async () => "other_account";
    await restore.click();
    await expect(page.getByText("different Point & Eat account")).toBeVisible();
    phone.store.plans = "offline";
    await page.getByRole("button", { name: "See plans" }).click();
    await expect(page.getByTestId("plans-error")).toContainText("Couldn't reach the App Store", { timeout: 15_000 });
    phone.store.plans = PLANS;
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByTestId("plan-annual")).toBeVisible();
    phone.store.restore = async (user) => (await stack(`revenuecat/set?user=${user}&plan=monthly`), true);
    await page.getByTestId("paywall").getByRole("button", { name: "Restore Purchases" }).click();
    await expect(page.getByTestId("paywall")).toHaveCount(0);
    await expect(page.getByTestId("current-plan")).toContainText("Monthly");
  });

  test("full access: no plans, no prices, nothing to buy", async ({ page }) => {
    const id = await enter(page, "Guest");
    await rows(`profiles?id=eq.${id}`, { method: "PATCH", body: JSON.stringify({ plan: "comp" }) });
    await page.goto(`${PHONE}/profile/plan`);
    await expect(page.getByTestId("current-plan")).toContainText("Full access");
    await expect(page.getByRole("button", { name: /See plans|Restore|Manage/ })).toHaveCount(0);
  });
});
