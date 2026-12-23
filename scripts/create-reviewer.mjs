#!/usr/bin/env node
/**
 * Creates (or refreshes) the account Apple's reviewers sign in with, with three
 * weeks of made-up meals, weigh-ins, water and workouts, and 50 free scans left.
 *
 *   node scripts/create-reviewer.mjs            create it, or refresh it before a new review
 *   node scripts/create-reviewer.mjs --remove   delete it when you no longer need it
 *
 * It asks for everything it needs and saves none of it:
 *   - your Supabase project URL, publishable key and secret key
 *   - a password you make up for the reviewer (you also type it into App Store Connect)
 * What you type for the secret key and the password is not shown on screen.
 *
 * Safe in production: it only ever touches one account, the one it made itself. If the
 * address already belongs to somebody else's account, it stops and changes nothing.
 */
import crypto from "node:crypto";
import readline from "node:readline";

const args = process.argv.slice(2);
const flag = (n) => args.includes(`--${n}`);
const value = (n, or) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : or);
const EMAIL = value("email", "appreview@pointandeat.com").trim().toLowerCase();
const APP = value("app", "https://app.pointandeat.com").replace(/\/$/, "");
const TZ = value("timezone", "America/Los_Angeles"); // where Apple's reviewers usually are
const MARK = "app_store_reviewer";

const stop = (message) => {
  console.error(`\nStopped: ${message}`);
  process.exit(1);
};

/** From the environment when set (for tests), otherwise typed in. */
async function ask(label, env, hidden = false) {
  if (process.env[env]) return process.env[env].trim();
  if (!process.stdin.isTTY) stop(`run this in a Terminal window, or set ${env}.`);
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  const answer = await new Promise((resolve) => {
    rl.question(`${label}: `, resolve);
    if (hidden) rl._writeToOutput = () => {};
  });
  rl.close();
  if (hidden) console.log("");
  return answer.trim();
}

const local = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
const url = (await ask("Supabase project URL (https://….supabase.co)", "REVIEWER_SUPABASE_URL")).replace(/\/$/, "");
if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url) && !local.test(url)) stop("that isn't a Supabase project URL.");
if (!APP.startsWith("https://") && !local.test(APP)) stop("the app address must start with https://");
const publishable = await ask("Publishable key (sb_publishable_…)", "REVIEWER_PUBLISHABLE_KEY");
const secret = await ask("Secret key (sb_secret_…, not shown while you type)", "REVIEWER_SECRET_KEY", true);
if (!publishable || !secret) stop("both keys are needed.");
if (publishable === secret || publishable.startsWith("sb_secret_")) stop("the publishable and secret keys are mixed up.");

async function call(where, path, { key, token = key, ...init } = {}) {
  let r;
  try {
    r = await fetch(`${where}${path}`, {
      ...init,
      // The new sb_ keys aren't sign-in tokens, so they only go in `apikey`.
      headers: { "content-type": "application/json", prefer: "return=representation", ...(key ? { apikey: key } : {}), ...(token && !token.startsWith("sb_") ? { authorization: `Bearer ${token}` } : {}) },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    stop(`couldn't reach ${where}. Check the address and your connection.`);
  }
  const text = await r.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {}
  if (!r.ok) stop(`${init.method ?? "GET"} ${path.split("?")[0]} answered ${r.status}: ${(body?.error_description ?? body?.msg ?? body?.message ?? body?.error ?? "no details").toString().slice(0, 200)}`);
  return body;
}
const admin = (path, init = {}) => call(url, path, { key: secret, ...init });
const rows = (query, init = {}) => admin(`/rest/v1/${query}`, init);

const [found] = await rows(`profiles?email=eq.${encodeURIComponent(EMAIL)}&select=id`);
const existing = found ? await admin(`/auth/v1/admin/users/${found.id}`) : null;
if (existing && existing.app_metadata?.created_by !== MARK) stop(`${EMAIL} is already someone's account and this script didn't make it. Nothing was changed. Use another address with --email.`);

if (flag("remove")) {
  if (!existing) stop(`there is no reviewer account for ${EMAIL}.`);
  await admin(`/auth/v1/admin/users/${existing.id}`, { method: "DELETE" });
  console.log(`Deleted ${EMAIL} and everything in it.`);
  process.exit(0);
}

const password = await ask("Make up a password for the reviewer (10 or more characters, not shown)", "REVIEWER_PASSWORD", true);
if (password.length < 10) stop("the password needs at least 10 characters.");
if (!process.env.REVIEWER_PASSWORD && password !== (await ask("Type it again", "REVIEWER_PASSWORD_AGAIN", true))) stop("the two passwords are different.");

const details = { password, email_confirm: true, app_metadata: { created_by: MARK }, user_metadata: { display_name: "Alex", terms_accepted_at: new Date().toISOString() } };
const user = existing
  ? await admin(`/auth/v1/admin/users/${existing.id}`, { method: "PUT", body: details })
  : await admin("/auth/v1/admin/users", { method: "POST", body: { email: EMAIL, ...details } });
const id = user.id;
console.log(existing ? "Refreshing the reviewer account…" : "Reviewer account made. Adding sample data…");

// Start clean, only ever for this one account.
for (const table of ["food_entries", "favorite_foods", "water_entries", "weight_entries", "exercise_entries", "email_preferences"]) await rows(`${table}?user_id=eq.${id}`, { method: "DELETE" });
await rows("email_preferences", { method: "POST", body: { user_id: id, marketing_opt_in: false, source: "admin" } });

const session = await call(url, "/auth/v1/token?grant_type=password", { key: publishable, method: "POST", body: { email: EMAIL, password } });
const send = (path, body, method = "POST") => call(APP, `/api${path}`, { token: session.access_token, method, body });

await send("/me", { display_name: "Alex", timezone: TZ, units: "imperial", theme: "system", onboarding_completed: true, preferences: { notificationsIntroSeen: true } }, "PATCH");
await send("/me/health", { birth_date: "1992-04-12", sex: "female", height_cm: 170, starting_weight_kg: 75.1, target_weight_kg: 68, activity_level: "light", goal: "lose", rate_kg_per_week: 0.4, exercise_days_per_week: 3 }, "PUT");
await send("/goals", { calories: 2050, protein_g: 130, carbs_g: 220, fat_g: 70, fiber_g: 28, water_ml: 2400, source: "calculated", retroactive: true });

const day = (ago) => new Date(Date.now() - ago * 86_400_000).toLocaleDateString("en-CA", { timeZone: TZ });
const now = new Date().toLocaleTimeString("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
const item = (name, quantity, unit, grams, calories, protein_g, carbs_g, fat_g, fiber_g, sodium_mg) => ({ name, quantity, unit, grams, calories, protein_g, carbs_g, fat_g, fiber_g, sugar_g: null, sat_fat_g: null, sodium_mg, cholesterol_mg: null, source: "user" });
const MEALS = {
  breakfast: [
    ["Greek yogurt with berries", [item("Greek yogurt, plain", 1, "cup", 245, 180, 23, 9, 5, 0, 85), item("Mixed berries", 0.75, "cup", 110, 60, 1, 14, 0, 4, 1), item("Granola", 0.25, "cup", 30, 130, 3, 20, 5, 2, 45)]],
    ["Oatmeal with banana", [item("Oatmeal, cooked", 1.5, "cups", 350, 240, 9, 42, 5, 6, 10), item("Banana", 1, "medium", 118, 105, 1, 27, 0, 3, 1), item("Peanut butter", 1, "tbsp", 16, 95, 4, 3, 8, 1, 70)]],
    ["Eggs and toast", [item("Eggs, scrambled", 2, "large", 122, 180, 12, 2, 13, 0, 180), item("Whole wheat toast", 2, "slices", 64, 160, 8, 28, 2, 4, 290), item("Avocado", 0.25, "medium", 50, 80, 1, 4, 7, 3, 4)]],
  ],
  lunch: [
    ["Chicken burrito bowl", [item("Grilled chicken", 5, "oz", 142, 235, 44, 0, 5, 0, 420), item("White rice", 1, "cup", 158, 205, 4, 45, 0, 1, 2), item("Black beans", 0.5, "cup", 86, 114, 8, 20, 0, 7, 200), item("Guacamole", 0.25, "cup", 57, 90, 1, 5, 8, 4, 180)]],
    ["Turkey sandwich and apple", [item("Turkey sandwich", 1, "sandwich", 220, 420, 30, 44, 13, 5, 980), item("Apple", 1, "medium", 182, 95, 0, 25, 0, 4, 2)]],
    ["Lentil soup and side salad", [item("Lentil soup", 1.5, "cups", 370, 270, 18, 42, 4, 14, 720), item("Side salad with vinaigrette", 1, "bowl", 150, 140, 2, 9, 11, 3, 210)]],
  ],
  snack: [
    ["Almonds", [item("Almonds", 1, "oz", 28, 164, 6, 6, 14, 4, 0)]],
    ["Protein shake", [item("Protein shake", 1, "bottle", 330, 160, 30, 5, 3, 1, 250)]],
  ],
  dinner: [
    ["Salmon, rice and greens", [item("Salmon, baked", 6, "oz", 170, 350, 38, 0, 21, 0, 100), item("Brown rice", 0.75, "cup", 146, 164, 4, 34, 1, 3, 7), item("Roasted broccoli", 1, "cup", 91, 80, 3, 8, 5, 3, 60)]],
    ["Pasta with turkey meat sauce", [item("Pasta, cooked", 1.5, "cups", 210, 330, 12, 65, 2, 4, 5), item("Turkey meat sauce", 1, "cup", 250, 260, 25, 16, 11, 4, 760)]],
    ["Chicken stir-fry", [item("Chicken breast", 5, "oz", 142, 230, 43, 0, 5, 0, 110), item("Stir-fried vegetables", 1.5, "cups", 240, 150, 5, 18, 7, 6, 640), item("White rice", 0.75, "cup", 119, 154, 3, 34, 0, 0, 1)]],
  ],
};
const AT = { breakfast: "08:05", lunch: "12:30", snack: "15:40", dinner: "18:50" };
let meals = 0;
for (let d = 20; d >= 0; d--) {
  for (const [i, [type, list]] of Object.entries(MEALS).entries()) {
    if (d === 0 && AT[type] > now) continue; // nothing in the future
    if ((d * 5 + i) % 11 === 4) continue; // nobody logs everything
    const [name, ingredients] = list[(d + i) % list.length];
    const { entry } = await send("/entries", { client_request_id: crypto.randomUUID(), name, method: "manual", meal_type: type, local_date: day(d), time: AT[type], ingredients });
    if (d === 1 && type !== "snack") await send("/favorites", { from_entry_id: entry.id });
    meals++;
  }
  for (const [time, amount_ml] of [["09:00", 355], ["13:00", 473], ["16:30", 473], ["20:00", 355]].slice(0, 2 + (d % 3)))
    if (d > 0 || time <= now) await send("/water", { client_request_id: crypto.randomUUID(), amount_ml, local_date: day(d), time });
  if (d % 2 === 0 && (d > 0 || now > "07:10")) await send("/weight", { client_request_id: crypto.randomUUID(), weight_kg: Math.round((73.4 + d * 0.075 + Math.sin(d * 1.7) * 0.22) * 100) / 100, local_date: day(d), time: "07:10" });
  if (d % 3 === 1) await send("/exercise", { activity: d % 2 ? "walking" : "strength", duration_min: 40, distance_km: d % 2 ? 3.4 : null, intensity: "moderate", local_date: day(d), time: "17:30" });
}

// Free scans count for life, so a refreshed account gets 50 more on top of what earlier reviews used.
const me = await call(APP, "/api/me", { token: session.access_token });
await rows(`profiles?id=eq.${id}`, { method: "PATCH", body: { trial_scan_limit: 50 + (me.plan?.used ?? 0) } });
const after = await call(APP, "/api/me", { token: session.access_token });
await call(url, "/auth/v1/logout", { key: publishable, token: session.access_token, method: "POST" });

console.log(`
Done.
  Address:      ${EMAIL}
  Password:     the one you just typed (it wasn't saved anywhere)
  Sample data:  ${meals} meals over three weeks, water, weigh-ins, workouts and favorites
  Plan:         ${after.plan?.plan}, ${after.plan?.remaining} scans left
  AI scanning:  ${after.ai?.features?.photo === false ? "NOT AVAILABLE. Check the AI settings before you submit." : "ready"}

Now type the address and password into App Store Connect > App Review Information.
Run this again just before every new submission, so the sample data is recent.`);
