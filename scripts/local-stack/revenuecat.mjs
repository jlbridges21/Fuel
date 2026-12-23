/**
 * Stands in for RevenueCat on the local test stack, so purchases can be tried
 * end to end without an account or money:
 *  - the part the iPhone SDK talks to (offerings, receipts, log in),
 *  - the part our server talks to (GET and DELETE /v1/subscribers/<id>),
 *  - webhooks to our server, sent only when a test asks for them.
 * Unlike the real one it does not check Apple's signatures. That is why
 * REVENUECAT_API_BASE_URL is ignored in production builds.
 */
import crypto from "node:crypto";

const PLANS = [
  { identifier: "$rc_annual", platform_product_identifier: "com.pointandeat.app.annual" },
  { identifier: "$rc_monthly", platform_product_identifier: "com.pointandeat.app.monthly" },
];
const PRICE = { "com.pointandeat.app.annual": 39.99, "com.pointandeat.app.monthly": 6.99 };
const SECRET = "sk_local_test";

/** Apple's original transaction id → { owner, subs: { productId: subscription } } */
const purchases = new Map();
const log = [];
const state = { down: false, transfer: "keep" };

const iso = (ms) => (ms ? new Date(ms).toISOString().replace(/\.\d+Z$/, "Z") : null);
const decode = (jws) => JSON.parse(Buffer.from(jws.split(".")[1], "base64url").toString());

function subscriber(id) {
  const subscriptions = {};
  for (const p of purchases.values())
    if (p.owner === id)
      for (const [k, s] of Object.entries(p.subs)) if (!subscriptions[k] || s.expires_date > subscriptions[k].expires_date) subscriptions[k] = s;
  const now = iso(Date.now());
  const live = Object.entries(subscriptions)
    .filter(([, s]) => (s.grace_period_expires_date ?? s.expires_date) > now && !s.refunded_at)
    .sort((a, b) => b[1].expires_date.localeCompare(a[1].expires_date));
  const entitlements = live.length ? { full_access: { expires_date: live[0][1].expires_date, grace_period_expires_date: null, product_identifier: live[0][0], purchase_date: live[0][1].purchase_date } } : {};
  return { request_date: now, request_date_ms: Date.now(), subscriber: { original_app_user_id: id, first_seen: "2026-01-01T00:00:00Z", last_seen: now, management_url: "https://apps.apple.com/account/subscriptions", non_subscriptions: {}, other_purchases: {}, original_application_version: "1.0", original_purchase_date: "2026-01-01T00:00:00Z", entitlements, subscriptions } };
}

/** What Apple signed: one transaction, or StoreKit's list of them. */
function transactionsIn(token) {
  if (!token) return [];
  if (token.split(".").length === 3) return [decode(token)];
  try {
    return (JSON.parse(Buffer.from(token, "base64").toString()).transactions ?? []).map(decode);
  } catch {
    return [];
  }
}

function record(userId, transactions) {
  for (const t of [...transactions].sort((a, b) => a.purchaseDate - b.purchaseDate)) {
    const otid = String(t.originalTransactionId);
    let p = purchases.get(otid);
    const active = p && Object.values(p.subs).some((s) => s.expires_date > iso(Date.now()) && !s.refunded_at);
    if (p && p.owner !== userId) {
      if (p.owner.startsWith("$RCAnonymousID")) p.owner = userId;
      else if (state.transfer === "keep" || active) return false;
      else p.owner = userId;
    }
    if (!p) purchases.set(otid, (p = { owner: userId, subs: {} }));
    // A new plan in the same group ends the old one.
    for (const [k, s] of Object.entries(p.subs)) if (k !== t.productId && s.expires_date > iso(t.purchaseDate)) s.expires_date = iso(t.purchaseDate);
    const old = p.subs[t.productId];
    p.subs[t.productId] = {
      ...(old ?? { unsubscribe_detected_at: null, billing_issues_detected_at: null, grace_period_expires_date: null }),
      auto_resume_date: null, is_sandbox: true, ownership_type: "PURCHASED", period_type: "normal", store: "app_store", refunded_at: iso(t.revocationDate),
      original_purchase_date: iso(t.originalPurchaseDate ?? t.purchaseDate), purchase_date: iso(t.purchaseDate), expires_date: iso(t.expiresDate), store_transaction_id: String(t.transactionId),
      price: { amount: PRICE[t.productId] ?? 0, currency: "USD" }, _otid: otid,
    };
  }
  return true;
}

export async function handleRevenueCat(req, res, url, { send, body }) {
  const p = url.pathname.replace("/revenuecat", ""); // the iPhone SDK drops the folder
  const text = req.method === "GET" ? "" : (await body(req)).toString();
  const json = text ? JSON.parse(text) : {};
  log.push({ method: req.method, path: p, user: json.app_user_id ?? null, key: String(req.headers.authorization ?? "").replace(/^Bearer /, "").slice(0, 14) });
  if (state.down) return send(res, 503, { code: 7110, message: "down for the test" });
  const one = /^\/v1\/subscribers\/([^/]+)$/.exec(p);
  if (one) {
    const id = decodeURIComponent(one[1]);
    if (req.method === "DELETE") {
      if (req.headers.authorization !== `Bearer ${SECRET}`) return send(res, 401, { code: 7225 });
      for (const [k, v] of purchases) if (v.owner === id) purchases.delete(k);
      return send(res, 200, { app_user_id: id, deleted: true });
    }
    return send(res, 200, subscriber(id));
  }
  if (p === "/v1/receipts") {
    const ok = record(json.app_user_id, transactionsIn(json.fetch_token));
    return ok ? send(res, 200, subscriber(json.app_user_id)) : send(res, 422, { code: 7102, message: "The receipt belongs to another customer." });
  }
  if (p === "/v1/subscribers/identify") return send(res, 200, subscriber(json.new_app_user_id));
  if (p.endsWith("/offerings")) return send(res, 200, { current_offering_id: "default", offerings: [{ identifier: "default", description: "Plans", metadata: null, packages: PLANS }], placements: null, targeting: null });
  if (p === "/v1/product_entitlement_mapping") return send(res, 200, { product_entitlement_mapping: Object.fromEntries(PLANS.map((x) => [x.platform_product_identifier, { product_identifier: x.platform_product_identifier, base_plan_id: null, entitlements: ["full_access"] }])) });
  return send(res, 200, {});
}

/**
 * Test controls, at /test/revenuecat/<what>?user=…
 *  set      plan=annual|monthly, days, canceled, grace, billing, refunded: what RevenueCat knows about a person
 *  webhook  type=RENEWAL… plus optional id, at, to: tell our server
 *  down, transfer, log, reset
 */
export async function handleRevenueCatTest(res, p, q, { send, appUrl }) {
  const what = p.replace("/revenuecat/", "");
  const product = `com.pointandeat.app.${q.plan ?? "monthly"}`;
  const day = 86_400_000;
  // What they really bought in the Simulator, if anything.
  const bought = [...purchases].find(([, v]) => v.owner === q.user)?.[0];
  const otid = q.otid ?? bought ?? `test-${q.user}`;
  if (what === "log") return send(res, 200, { log });
  if (what === "reset") return purchases.clear(), (log.length = 0), Object.assign(state, { down: false, transfer: "keep" }), send(res, 200, {});
  if (what === "down") return (state.down = q.on === "1"), send(res, 200, {});
  if (what === "transfer") return (state.transfer = q.mode), send(res, 200, {});
  if (what === "set") {
    const end = Date.now() + Number(q.days ?? 30) * day;
    const start = end - (q.plan === "annual" ? 365 : 30) * day;
    record(q.user, [{ originalTransactionId: otid, transactionId: crypto.randomUUID(), productId: product, purchaseDate: Math.min(start, Date.now()), expiresDate: end, revocationDate: q.refunded ? Date.now() : undefined }]);
    const sub = purchases.get(otid).subs[product];
    sub.unsubscribe_detected_at = q.canceled ? iso(Date.now()) : null;
    sub.billing_issues_detected_at = q.billing ? iso(Date.now()) : null;
    sub.grace_period_expires_date = q.grace ? iso(Date.now() + Number(q.grace) * day) : null;
    return send(res, 200, sub);
  }
  if (what === "webhook") {
    const end = Date.now() + Number(q.days ?? 30) * day;
    const event = {
      id: q.id ?? crypto.randomUUID(), type: q.type, app_user_id: q.user, original_app_user_id: q.user, aliases: [q.user], environment: q.env ?? "SANDBOX", store: "APP_STORE",
      product_id: product, entitlement_ids: ["full_access"], period_type: "NORMAL", event_timestamp_ms: Number(q.at ?? Date.now()), purchased_at_ms: end - 30 * day, expiration_at_ms: end,
      original_transaction_id: otid, transaction_id: crypto.randomUUID(), price: PRICE[product], currency: "USD", price_in_purchased_currency: PRICE[product],
      ...(q.reason ? { cancel_reason: q.reason } : {}), ...(q.type === "TRANSFER" ? { transferred_from: [q.user], transferred_to: [q.to], app_user_id: undefined } : {}),
    };
    const r = await fetch(`${appUrl}/api/webhooks/revenuecat`, { method: "POST", headers: { "content-type": "application/json", authorization: "local-test-webhook" }, body: JSON.stringify({ api_version: "1.0", event }) });
    return send(res, 200, { status: r.status, answer: await r.json() });
  }
  return send(res, 404, {});
}
