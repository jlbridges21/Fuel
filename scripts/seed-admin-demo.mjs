#!/usr/bin/env node
/**
 * Fills the LOCAL test stack with ~300 realistic fake users across 90 days so
 * every admin dashboard has something to show: sign-ups with attribution,
 * scans, app opens, trials hitting limits, subscriptions/renewals/
 * cancellations/refunds, AI costs, message logs and automation enrollments.
 *
 *   node scripts/local-stack/stack.mjs          # in one terminal
 *   node scripts/seed-admin-demo.mjs            # in another (reads .env.e2e)
 *
 * Refuses to run unless the Supabase URL is localhost/127.0.0.1. Creates no
 * food, weight or photo rows: meals appear only as meal_logged events.
 *
 * Demo logins (local stack only): owner@demo.test and staff@demo.test,
 * password "demo-pass-123" (Owner and Staff roles).
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");

function loadEnv(file) {
  const out = {};
  if (!fs.existsSync(file)) return out;
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  return out;
}
const env = { ...loadEnv(path.join(ROOT, ".env.e2e")), ...process.env };
const URL_BASE = (env.SEED_SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/$/, "");
const SERVICE = env.SEED_SERVICE_KEY || env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY;
const ANON = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

if (!URL_BASE || !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(URL_BASE)) {
  console.error(`Refusing to seed: ${URL_BASE || "(no URL)"} is not the local test stack (localhost / 127.0.0.1).`);
  process.exit(1);
}
if (!SERVICE || !ANON) {
  console.error("Missing SUPABASE_SECRET_KEY / NEXT_PUBLIC_SUPABASE_ANON_KEY (see .env.e2e).");
  process.exit(1);
}

const USERS = Number(process.env.SEED_USERS ?? 300);
const DAYS = 90;
const DEMO_PASSWORD = "demo-pass-123";
const now = Date.now();
const DAY = 86_400_000;

// Deterministic randomness so reruns look the same.
let seed = 42;
const rand = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const chance = (p) => rand() < p;
const iso = (t) => new Date(t).toISOString();
const uuid = () => crypto.randomUUID();

async function rest(method, table, body, query = "") {
  const res = await fetch(`${URL_BASE}/rest/v1/${table}${query}`, {
    method,
    headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, "Content-Type": "application/json", Prefer: "return=minimal,resolution=ignore-duplicates,missing=default" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${table}${query}: ${res.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}
async function insertMany(table, rows, chunk = 500) {
  // PostgREST bulk inserts need one column list; missing keys then take the column default.
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))].join(",");
  for (let i = 0; i < rows.length; i += chunk) await rest("POST", table, rows.slice(i, i + chunk), `?columns=${cols}`);
}
async function rpc(fn, args = {}) {
  const res = await fetch(`${URL_BASE}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
  if (!res.ok) throw new Error(`rpc ${fn}: ${res.status} ${(await res.text()).slice(0, 200)}`);
}

async function signUp(email, name) {
  const res = await fetch(`${URL_BASE}/auth/v1/signup`, {
    method: "POST",
    headers: { apikey: ANON, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: DEMO_PASSWORD, data: { display_name: name } }),
  });
  const j = await res.json().catch(() => ({}));
  const id = j?.user?.id ?? j?.id;
  if (id) return id;
  // Already exists → look the profile up.
  const rows = await rest("GET", "profiles", undefined, `?email=eq.${encodeURIComponent(email)}&select=id`);
  if (rows?.[0]?.id) return rows[0].id;
  throw new Error(`Couldn't create ${email}: ${JSON.stringify(j).slice(0, 200)}`);
}

const FIRST = ["Ava", "Liam", "Mia", "Noah", "Zoe", "Eli", "Ruby", "Leo", "Ivy", "Max", "Nora", "Owen", "Lucy", "Jack", "Ella", "Sam", "Maya", "Ben", "Cora", "Theo"];
const SOURCES = [
  { utm_source: "google", utm_medium: "organic", weight: 26 },
  { utm_source: "tiktok", utm_medium: "social", utm_campaign: "launch_ugc", weight: 18 },
  { utm_source: "instagram", utm_medium: "social", utm_campaign: "reels_dec", weight: 12 },
  { utm_source: "apple_search_ads", utm_medium: "cpc", utm_campaign: "brand", weight: 14 },
  { utm_source: "reddit", utm_medium: "referral", weight: 6 },
  { utm_source: "blog", utm_medium: "content", weight: 12, blog: true },
  { utm_source: null, utm_medium: null, weight: 12 },
];
const BLOG = ["how-many-calories-in-a-burrito-bowl", "protein-goal-calculator-guide", "eating-out-on-a-cut", "calorie-counting-without-a-scale"];
function pickSource() {
  const total = SOURCES.reduce((s, x) => s + x.weight, 0);
  let r = rand() * total;
  for (const s of SOURCES) if ((r -= s.weight) <= 0) return s;
  return SOURCES[0];
}

async function main() {
  const already = await rest("GET", "profiles", undefined, "?email=eq.demo001@demo.test&select=id");
  if (already?.length) {
    console.log("[seed] Demo data is already loaded (demo001@demo.test exists). Restart the local stack for a fresh database.");
    return;
  }
  console.log(`[seed] ${URL_BASE}: creating ${USERS} demo users…`);
  // Demo admin accounts.
  const ownerId = await signUp("owner@demo.test", "Demo Owner");
  const staffId = await signUp("staff@demo.test", "Demo Staff");
  await rest("PATCH", "profiles", { role: "super_admin", plan: "comp", onboarding_completed: true }, `?id=eq.${ownerId}`);
  await rest("PATCH", "profiles", { role: "staff", plan: "comp", onboarding_completed: true }, `?id=eq.${staffId}`);

  const flows = await rest("GET", "automation_flows", undefined, "?select=id,seed_key,published_version_id&seed_key=not.is.null").catch(() => []);
  const templates = await rest("GET", "email_templates", undefined, "?select=id,seed_key&seed_key=not.is.null").catch(() => []);
  const flowBy = Object.fromEntries((flows ?? []).map((f) => [f.seed_key, f]));
  const tplBy = Object.fromEntries((templates ?? []).map((t) => [t.seed_key, t.id]));

  const events = [];
  const usage = [];
  const attribution = [];
  const subs = [];
  const txs = [];
  const messages = [];
  const enrollments = [];
  const profilePatches = [];

  for (let i = 0; i < USERS; i++) {
    // More sign-ups recently (growth).
    const ageDays = Math.floor(Math.pow(rand(), 1.6) * DAYS);
    const signup = now - ageDays * DAY - Math.floor(rand() * DAY);
    const name = `${pick(FIRST)} ${String.fromCharCode(65 + Math.floor(rand() * 26))}.`;
    const email = `demo${String(i + 1).padStart(3, "0")}@demo.test`;
    const id = await signUp(email, name);
    if (i % 50 === 0) console.log(`[seed]   ${i}/${USERS} users`);

    const src = pickSource();
    const landing = src.blog ? `/blog/${pick(BLOG)}` : pick(["/", "/", "/features", "/pricing", "/download"]);
    attribution.push({
      user_id: id,
      utm_source: src.utm_source,
      utm_medium: src.utm_medium,
      utm_campaign: src.utm_campaign ?? null,
      referrer_host: src.utm_source === "reddit" ? "www.reddit.com" : src.utm_source === "google" ? "www.google.com" : null,
      landing_path: landing,
      blog_slug: src.blog ? landing.slice(6) : null,
      first_seen_at: iso(signup - Math.floor(rand() * 3 * DAY)),
    });
    events.push({ user_id: id, name: "install", source: "app", occurred_at: iso(signup - 60_000), dedupe_key: `demo:install:${id}` });

    const onboarded = chance(0.82);
    const engagement = onboarded ? Math.pow(rand(), 0.8) : 0; // 0..1
    let scans = onboarded ? Math.floor(engagement * engagement * 75) : 0;
    const lastActiveDays = Math.max(0, Math.floor(ageDays * (1 - engagement)));
    let plan = "trial";


    // App opens: a decaying daily habit.
    for (let d = 0; d <= ageDays - lastActiveDays; d++) {
      if (chance(0.25 + engagement * 0.6)) {
        events.push({ user_id: id, name: "app_opened", source: "app", occurred_at: iso(signup + d * DAY + 8 * 3600_000 + rand() * 12 * 3600_000), dedupe_key: `demo:open:${id}:${d}` });
      }
    }
    // Scans spread across the active span; trial users stop at 50.
    const span = Math.max(1, ageDays - lastActiveDays) * DAY;
    const limit = 50;
    const convertsEarly = chance(0.06 + engagement * 0.08);
    const willConvertAtLimit = chance(0.38);
    let paidAt = null;
    const scanTimes = Array.from({ length: scans }, () => signup + 15 * 60_000 + rand() * span).sort((a, b) => a - b);
    let n = 0;
    for (const t of scanTimes) {
      if (plan === "trial" && n >= limit) break;
      n++;
      const feature = pick(["photo", "photo", "photo", "label", "text"]);
      const reqId = uuid();
      usage.push({ user_id: id, request_id: reqId, feature, provider: feature === "text" ? "anthropic" : "openai", model: "demo", status: "success", estimated_cost_usd: Number((0.002 + rand() * (feature === "photo" ? 0.018 : 0.006)).toFixed(5)), created_at: iso(t), completed_at: iso(t + 4000) });
      events.push({ user_id: id, name: "scan_completed", props: { feature, scan_number: n, success: true }, source: "server", occurred_at: iso(t), dedupe_key: `scan:${reqId}` });
      if (chance(0.85)) events.push({ user_id: id, name: "meal_logged", props: { method: feature }, source: "server", occurred_at: iso(t + 60_000), dedupe_key: `demo:meal:${reqId}` });
      if (plan === "trial" && n === limit - 10) events.push({ user_id: id, name: "trial_limit_warning", props: { scans_used: n, scans_remaining: 10, limit }, source: "server", occurred_at: iso(t), dedupe_key: `trial_warning:${id}:${limit}` });
      if (plan === "trial" && n === limit) {
        events.push({ user_id: id, name: "trial_limit_reached", props: { scans_used: n, limit }, source: "server", occurred_at: iso(t), dedupe_key: `trial_reached:${id}:${limit}` });
        events.push({ user_id: id, name: "paywall_viewed", props: { placement: "trial_ended" }, source: "server", occurred_at: iso(t + 5000), dedupe_key: `paywall:${id}:trial_ended:${iso(t).slice(0, 10)}` });
        if (willConvertAtLimit) {
          paidAt = t + rand() * 2 * DAY;
          plan = "paid";
        }
      }
      if (plan === "trial" && convertsEarly && n === 12) {
        events.push({ user_id: id, name: "paywall_viewed", props: { placement: "settings" }, source: "app", occurred_at: iso(t), dedupe_key: `paywall:${id}:settings:${iso(t).slice(0, 10)}` });
        paidAt = t + 3600_000;
        plan = "paid";
      }
    }
    scans = n;

    // Subscription lifecycle.
    let finalPlan = "trial";
    if (paidAt && paidAt < now) {
      const annual = chance(0.42);
      const price = annual ? 39.99 : 6.99;
      const store = chance(0.78) ? "app_store" : "play_store";
      const fee = 0.15;
      const otid = `demo_${id.slice(0, 8)}`;
      const subId = uuid();
      let status = "active";
      let cancelledAt = null;
      let expiredAt = null;
      let refundedAt = null;
      let billingIssueAt = null;
      let periodEnd = paidAt + (annual ? 365 : 30) * DAY;
      events.push({ user_id: id, name: "subscription_started", props: { product: annual ? "pe_annual" : "pe_monthly", store }, source: "revenuecat", occurred_at: iso(paidAt), dedupe_key: `demo:rc:start:${id}` });
      events.push({ user_id: id, name: "trial_converted", props: { product: annual ? "pe_annual" : "pe_monthly" }, source: "revenuecat", occurred_at: iso(paidAt), dedupe_key: `demo:rc:conv:${id}` });
      txs.push({ user_id: id, subscription_id: subId, rc_event_id: `demo_tx_${id}_0`, store, product_id: annual ? "pe_annual" : "pe_monthly", billing_period: annual ? "annual" : "monthly", period_type: "normal", gross_usd: price, store_fee_usd: +(price * fee).toFixed(4), net_usd: +(price * (1 - fee)).toFixed(4), occurred_at: iso(paidAt) });
      // Monthly renewals.
      if (!annual) {
        let k = 1;
        while (paidAt + k * 30 * DAY < now) {
          const t = paidAt + k * 30 * DAY;
          if (chance(0.08)) {
            status = "cancelled_pending";
            cancelledAt = t - 5 * DAY;
            events.push({ user_id: id, name: "subscription_cancelled", props: { reason: "UNSUBSCRIBE" }, source: "revenuecat", occurred_at: iso(cancelledAt), dedupe_key: `demo:rc:cancel:${id}` });
            if (t < now) {
              status = "expired";
              expiredAt = t;
              events.push({ user_id: id, name: "subscription_expired", source: "revenuecat", occurred_at: iso(t), dedupe_key: `demo:rc:exp:${id}` });
            }
            break;
          }
          txs.push({ user_id: id, subscription_id: subId, rc_event_id: `demo_tx_${id}_${k}`, store, product_id: "pe_monthly", billing_period: "monthly", period_type: "normal", gross_usd: price, store_fee_usd: +(price * fee).toFixed(4), net_usd: +(price * (1 - fee)).toFixed(4), occurred_at: iso(t) });
          events.push({ user_id: id, name: "subscription_renewed", source: "revenuecat", occurred_at: iso(t), dedupe_key: `demo:rc:renew:${id}:${k}` });
          periodEnd = t + 30 * DAY;
          k++;
        }
      }
      if (status === "active" && chance(0.03)) {
        status = "refunded";
        refundedAt = paidAt + 2 * DAY;
        txs.push({ user_id: id, subscription_id: subId, rc_event_id: `demo_tx_${id}_refund`, store, product_id: annual ? "pe_annual" : "pe_monthly", billing_period: annual ? "annual" : "monthly", period_type: "normal", gross_usd: -price, store_fee_usd: -(price * fee).toFixed(4), net_usd: -(price * (1 - fee)).toFixed(4), is_refund: true, occurred_at: iso(refundedAt) });
        events.push({ user_id: id, name: "refunded", source: "revenuecat", occurred_at: iso(refundedAt), dedupe_key: `demo:rc:refund:${id}` });
      } else if (status === "active" && chance(0.04)) {
        status = "billing_issue";
        billingIssueAt = now - rand() * 3 * DAY;
        events.push({ user_id: id, name: "billing_issue", source: "revenuecat", occurred_at: iso(billingIssueAt), dedupe_key: `demo:rc:billing:${id}` });
      } else if (status === "active" && chance(0.07)) {
        status = "cancelled_pending";
        cancelledAt = now - rand() * 10 * DAY;
        events.push({ user_id: id, name: "subscription_cancelled", props: { reason: "UNSUBSCRIBE" }, source: "revenuecat", occurred_at: iso(cancelledAt), dedupe_key: `demo:rc:cancel:${id}` });
      }
      subs.push({
        id: subId,
        user_id: id,
        store,
        original_transaction_id: otid,
        product_id: annual ? "pe_annual" : "pe_monthly",
        entitlement: "premium",
        period_type: "normal",
        status,
        billing_period: annual ? "annual" : "monthly",
        price_usd: price,
        price_local: price,
        currency: "USD",
        purchased_at: iso(paidAt),
        first_paid_at: iso(paidAt),
        current_period_end: iso(periodEnd),
        will_renew: status === "active" || status === "billing_issue",
        cancelled_at: cancelledAt ? iso(cancelledAt) : null,
        billing_issue_at: billingIssueAt ? iso(billingIssueAt) : null,
        expired_at: expiredAt ? iso(expiredAt) : null,
        refunded_at: refundedAt ? iso(refundedAt) : null,
      });
      finalPlan = ["active", "billing_issue", "cancelled_pending", "in_grace"].includes(status) ? (annual ? "annual" : "monthly") : "trial";
    }
    profilePatches.push({ id, created_at: iso(signup), onboarding_completed: onboarded, plan: finalPlan, timezone: pick(["America/Chicago", "America/New_York", "America/Los_Angeles", "America/Denver", "Europe/London"]) });

    // Messages + enrollments from the trial nurture flow.
    const nurture = flowBy.flow_trial_nurture;
    if (nurture?.published_version_id && ageDays >= 1) {
      const entered = signup + 60_000;
      const done = ageDays >= 3;
      const branch = scans === 0 ? "No scans" : scans >= 10 ? "10+ scans" : "Some scans";
      const tpl = scans === 0 ? tplBy.tpl_first_scan : scans >= 10 ? tplBy.tpl_on_a_roll : tplBy.tpl_three_tips;
      const enrollmentId = uuid();
      const goalMet = finalPlan !== "trial" && paidAt && paidAt - entered < 7 * DAY;
      enrollments.push({ id: enrollmentId, flow_id: nurture.id, version_id: nurture.published_version_id, user_id: id, status: goalMet ? "goal_met" : done ? "completed" : "active", current_node: done ? null : "wait_1", next_run_at: done ? null : iso(now + DAY), path: ["trigger", "wait_1", "branch"], entered_at: iso(entered), completed_at: done ? iso(entered + 3 * DAY) : null });
      if (tpl) {
        const sentAt = entered + DAY + 2 * 3600_000;
        const opened = chance(0.48);
        const clicked = opened && chance(0.3);
        const bounced = !opened && chance(0.02);
        messages.push({ user_id: id, to_email: email, channel: "email", category: "marketing", flow_id: nurture.id, version_id: nurture.published_version_id, enrollment_id: enrollmentId, node_id: "email", template_id: tpl, subject: branch, status: bounced ? "bounced" : clicked ? "clicked" : opened ? "opened" : "delivered", provider_id: `demo_${uuid()}`, created_at: iso(sentAt), sent_at: iso(sentAt), delivered_at: bounced ? null : iso(sentAt + 30_000), opened_at: opened ? iso(sentAt + 3600_000) : null, clicked_at: clicked ? iso(sentAt + 3700_000) : null, bounced_at: bounced ? iso(sentAt + 30_000) : null });
        events.push({ user_id: id, name: "email_sent", props: { template: tpl.slice(0, 8) }, source: "server", occurred_at: iso(sentAt), dedupe_key: `demo:email:${enrollmentId}` });
      }
    }
  }

  console.log("[seed] writing profiles, attribution, usage, events…");
  for (const p of profilePatches) await rest("PATCH", "profiles", { created_at: p.created_at, onboarding_completed: p.onboarding_completed, plan: p.plan, timezone: p.timezone }, `?id=eq.${p.id}`);
  // signed_up events were written at insert time; move them to the back-dated sign-up time.
  for (const p of profilePatches) {
    await rest("PATCH", "events", { occurred_at: p.created_at }, `?user_id=eq.${p.id}&name=eq.signed_up`);
    // onboarding_completed is written by a trigger when the flag flips; move it to just after sign-up.
    if (p.onboarding_completed) await rest("PATCH", "events", { occurred_at: new Date(Date.parse(p.created_at) + 10 * 60_000).toISOString() }, `?user_id=eq.${p.id}&name=eq.onboarding_completed`);
  }
  await insertMany("user_attribution", attribution);
  await insertMany("ai_usage_logs", usage);
  await insertMany("events", events.map((e) => ({ props: {}, ...e })));
  await insertMany("subscriptions", subs);
  await insertMany("revenue_transactions", txs);
  if (enrollments.length) await insertMany("automation_enrollments", enrollments);
  if (messages.length) await insertMany("message_log", messages);

  // Marketing spend: weekly per paid channel.
  const spend = [];
  for (let w = 0; w < 13; w++) {
    const d = new Date(now - w * 7 * DAY).toISOString().slice(0, 10);
    spend.push({ spend_date: d, channel: "tiktok", amount_usd: Math.round(120 + rand() * 80), notes: "Spark ads (demo)", created_by: ownerId });
    spend.push({ spend_date: d, channel: "apple_search_ads", amount_usd: Math.round(90 + rand() * 60), notes: "Brand + category (demo)", created_by: ownerId });
    if (w % 2 === 0) spend.push({ spend_date: d, channel: "instagram", amount_usd: Math.round(60 + rand() * 40), notes: "Reels (demo)", created_by: ownerId });
  }
  await insertMany("marketing_spend", spend);

  await rpc("ops_refresh_user_facts");
  console.log(`[seed] done: ${USERS} users, ${events.length} events, ${usage.length} scans, ${subs.length} subscriptions, ${txs.length} transactions, ${messages.length} emails.`);
  console.log("[seed] sign in at http://admin.localhost:3100 (e2e server) as owner@demo.test / demo-pass-123 or staff@demo.test.");
}

main().catch((e) => {
  console.error("[seed] failed:", e.message);
  process.exit(1);
});
