#!/usr/bin/env node
/**
 * Local Supabase-compatible test stack (no Docker):
 *   - PostgreSQL (real) with Fuel's migrations and RLS
 *   - PostgREST (real) for /rest/v1 — RLS enforced exactly as in Supabase
 *   - A small gateway emulating the subset of Supabase Auth (/auth/v1) and
 *     Storage (/storage/v1) endpoints Fuel uses.
 * Used by Playwright end-to-end tests. NOT for production.
 */
import { spawn, execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import pg from "pg";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
export const JWT_SECRET = "fuel-local-test-jwt-secret-0123456789abcdef";
// Internal ports are chosen dynamically so leftover processes never block a run.
async function freePort() {
  const net = await import("node:net");
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}
const PG_PORT = Number(process.env.FUEL_STACK_PG_PORT ?? (await freePort()));
const REST_PORT = await freePort();
const GATEWAY_PORT = Number(process.env.FUEL_STACK_PORT ?? 54321);
const PG_BIN = ["/opt/homebrew/opt/postgresql@17/bin", "/usr/local/opt/postgresql@17/bin"].find((p) => fs.existsSync(p)) ?? "";
const bin = (n) => (PG_BIN ? path.join(PG_BIN, n) : n);

// ---- JWT helpers ------------------------------------------------------------------
const b64u = (b) => Buffer.from(b).toString("base64url");
export function signJwt(payload, ttl = 3600) {
  const now = Math.floor(Date.now() / 1000);
  const body = { iat: now, exp: now + ttl, iss: "fuel-local", ...payload };
  const head = b64u(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const data = `${head}.${b64u(JSON.stringify(body))}`;
  return `${data}.${crypto.createHmac("sha256", JWT_SECRET).update(data).digest("base64url")}`;
}
function verifyJwt(token) {
  try {
    const [h, p, s] = token.split(".");
    const expected = crypto.createHmac("sha256", JWT_SECRET).update(`${h}.${p}`).digest("base64url");
    if (expected !== s) return null;
    const payload = JSON.parse(Buffer.from(p, "base64url").toString());
    if (payload.exp < Date.now() / 1000) return null;
    return payload;
  } catch {
    return null;
  }
}
export const ANON_KEY = signJwt({ role: "anon" }, 10 * 365 * 86400);
export const SERVICE_KEY = signJwt({ role: "service_role" }, 10 * 365 * 86400);

if (process.argv.includes("--print-keys")) {
  console.log(JSON.stringify({ ANON_KEY, SERVICE_KEY }));
  process.exit(0);
}

// ---- Postgres ----------------------------------------------------------------------------
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "fuel-stack-"));
const env = { ...process.env, LC_ALL: "en_US.UTF-8", LANG: "en_US.UTF-8" };
execFileSync(bin("initdb"), ["-D", dataDir, "-U", "postgres", "--auth=trust"], { env, stdio: "ignore" });
execFileSync(bin("pg_ctl"), ["-D", dataDir, "-o", `-p ${PG_PORT} -k ${dataDir} -c listen_addresses=127.0.0.1`, "-l", path.join(dataDir, "log"), "-w", "start"], { env, stdio: "ignore" });
const psql = (file) => execFileSync(bin("psql"), ["-h", "127.0.0.1", "-p", String(PG_PORT), "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-q", "-f", file], { env, stdio: "ignore" });
psql(path.join(ROOT, "tests/db/00_supabase_stubs.sql"));
for (const f of fs.readdirSync(path.join(ROOT, "supabase/migrations")).sort()) psql(path.join(ROOT, "supabase/migrations", f));

const db = new pg.Pool({ host: "127.0.0.1", port: PG_PORT, user: "postgres", database: "postgres", max: 5 });
await db.query(`
  insert into public.approved_emails (email, grant_role) values
    ('alice@fuel.test','user'), ('bob@fuel.test','user'),
    ('carol@fuel.test','user'), ('dave@fuel.test','user'), ('erin@fuel.test','user'),
    ('frank@fuel.test','user'), ('gina@fuel.test','user'), ('dad@fuel.test','user'), ('henry@fuel.test','user'), ('ivy@fuel.test','user'), ('jade@fuel.test','user'), ('kai@fuel.test','user'), ('lena@fuel.test','user'),
    -- Fuel Run is admin-only for launch, so its test accounts are admins.
    ('runner@fuel.test','super_admin'), ('runner2@fuel.test','super_admin')
  on conflict do nothing;
  notify pgrst, 'reload schema';
`);

// ---- PostgREST ---------------------------------------------------------------------------
const restConf = path.join(dataDir, "postgrest.conf");
fs.writeFileSync(
  restConf,
  [
    `db-uri = "postgres://postgres@127.0.0.1:${PG_PORT}/postgres"`,
    `db-schemas = "public"`,
    `db-anon-role = "anon"`,
    `jwt-secret = "${JWT_SECRET}"`,
    `server-port = ${REST_PORT}`,
    `server-host = "127.0.0.1"`,
    `db-pool = 10`,
  ].join("\n"),
);
const rest = spawn("postgrest", [restConf], { stdio: ["ignore", "ignore", "inherit"] });

const children = [rest];
function shutdown() {
  for (const c of children) c.kill("SIGTERM");
  try {
    execFileSync(bin("pg_ctl"), ["-D", dataDir, "-m", "immediate", "stop"], { env, stdio: "ignore" });
  } catch {
    /* ignore */
  }
  fs.rmSync(dataDir, { recursive: true, force: true });
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
process.on("SIGHUP", shutdown);

// ---- Gateway: auth + storage emulation, /rest/v1 proxy -------------------------------------------------
const refreshTokens = new Map();
const files = new Map(); // `${bucket}/${path}` → { buf, type, created_at }

async function userRow(id) {
  const { rows } = await db.query("select id, email, raw_user_meta_data, email_confirmed_at, banned_until, last_sign_in_at, created_at from auth.users where id = $1", [id]);
  return rows[0];
}
function userJson(u) {
  return {
    id: u.id,
    aud: "authenticated",
    role: "authenticated",
    email: u.email,
    email_confirmed_at: u.email_confirmed_at,
    user_metadata: u.raw_user_meta_data ?? {},
    app_metadata: { provider: "email", providers: ["email"] },
    created_at: u.created_at,
    last_sign_in_at: u.last_sign_in_at,
    banned_until: u.banned_until,
    identities: [],
  };
}
function session(u) {
  const access_token = signJwt({ sub: u.id, role: "authenticated", aud: "authenticated", email: u.email, session_id: crypto.randomUUID() });
  const refresh_token = crypto.randomBytes(16).toString("hex");
  refreshTokens.set(refresh_token, u.id);
  return { access_token, token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token, user: userJson(u) };
}
function bearer(req) {
  const h = req.headers.authorization ?? "";
  const t = h.startsWith("Bearer ") ? h.slice(7) : req.headers.apikey;
  return t ? verifyJwt(t) : null;
}
async function body(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return Buffer.concat(chunks);
}
function send(res, status, data, headers = {}) {
  res.writeHead(status, { "content-type": "application/json", "access-control-allow-origin": "*", ...headers });
  res.end(data === undefined ? "" : JSON.stringify(data));
}
const authErr = (res, status, code, msg) => send(res, status, { code: status, error_code: code, msg, message: msg });

async function handleAuth(req, res, url) {
  const p = url.pathname.replace("/auth/v1", "");
  const claims = bearer(req);
  if (req.method === "POST" && p === "/token") {
    const b = JSON.parse((await body(req)).toString() || "{}");
    const grant = url.searchParams.get("grant_type");
    if (grant === "password") {
      const { rows } = await db.query("select * from auth.users where lower(email) = lower($1) and encrypted_password = crypt($2, encrypted_password)", [b.email, b.password ?? ""]);
      const u = rows[0];
      if (!u) return authErr(res, 400, "invalid_credentials", "Invalid login credentials");
      if (u.banned_until && new Date(u.banned_until) > new Date()) return authErr(res, 400, "user_banned", "User is banned");
      await db.query("update auth.users set last_sign_in_at = now() where id = $1", [u.id]);
      return send(res, 200, session(await userRow(u.id)));
    }
    if (grant === "refresh_token") {
      const id = refreshTokens.get(b.refresh_token);
      if (!id) return authErr(res, 400, "refresh_token_not_found", "Invalid Refresh Token");
      refreshTokens.delete(b.refresh_token);
      const u = await userRow(id);
      if (!u) return authErr(res, 400, "user_not_found", "User not found");
      return send(res, 200, session(u));
    }
    return authErr(res, 400, "unsupported_grant_type", "Unsupported grant");
  }
  if (req.method === "POST" && p === "/signup") {
    const b = JSON.parse((await body(req)).toString() || "{}");
    try {
      const { rows } = await db.query(
        "insert into auth.users (email, encrypted_password, raw_user_meta_data, email_confirmed_at) values ($1, crypt($2, gen_salt('bf')), $3, now()) returning id",
        [b.email, b.password, b.data ?? {}],
      );
      return send(res, 200, session(await userRow(rows[0].id)));
    } catch (e) {
      if (String(e.message).includes("duplicate")) return authErr(res, 422, "user_already_exists", "User already registered");
      return authErr(res, 500, "unexpected_failure", "Database error saving new user");
    }
  }
  if (p === "/user") {
    if (!claims?.sub) return authErr(res, 401, "bad_jwt", "invalid JWT");
    const u = await userRow(claims.sub);
    if (!u) return authErr(res, 403, "user_not_found", "User from sub claim in JWT does not exist");
    if (req.method === "PUT") {
      const b = JSON.parse((await body(req)).toString() || "{}");
      if (b.password) await db.query("update auth.users set encrypted_password = crypt($2, gen_salt('bf')) where id = $1", [u.id, b.password]);
    }
    return send(res, 200, userJson(await userRow(u.id)));
  }
  if (p === "/logout") return send(res, 204);
  if (p === "/recover") return send(res, 200, {});
  // Admin endpoints (service role only)
  if (p.startsWith("/admin/users") || p === "/invite") {
    if (claims?.role !== "service_role") return authErr(res, 403, "not_admin", "User not allowed");
    const id = p.split("/")[3];
    if (req.method === "GET" && !id) {
      const { rows } = await db.query("select id, email, raw_user_meta_data, email_confirmed_at, banned_until, last_sign_in_at, created_at from auth.users");
      return send(res, 200, { users: rows.map(userJson), aud: "authenticated" });
    }
    if (req.method === "DELETE" && id) {
      await db.query("delete from auth.users where id = $1", [id]);
      return send(res, 200, {});
    }
    if (req.method === "PUT" && id) {
      const b = JSON.parse((await body(req)).toString() || "{}");
      if (b.ban_duration) await db.query("update auth.users set banned_until = case when $2 = 'none' then null else now() + interval '100 years' end where id = $1", [id, b.ban_duration]);
      return send(res, 200, userJson(await userRow(id)));
    }
    if (p === "/invite") return send(res, 200, {});
  }
  return authErr(res, 404, "not_found", "Not found");
}

function canAccess(claims, bucket, objectPath) {
  if (!claims) return false;
  if (claims.role === "service_role") return true;
  return claims.role === "authenticated" && objectPath.split("/")[0] === claims.sub && ["meal-photos", "progress-photos"].includes(bucket);
}

async function handleStorage(req, res, url) {
  const p = decodeURIComponent(url.pathname.replace("/storage/v1", ""));
  const claims = bearer(req);
  let m;
  if ((m = p.match(/^\/object\/sign\/([^/]+)$/)) && req.method === "POST") {
    const b = JSON.parse((await body(req)).toString() || "{}");
    const out = (b.paths ?? []).map((op) => {
      if (!canAccess(claims, m[1], op) || !files.has(`${m[1]}/${op}`)) return { path: op, error: "Object not found", signedURL: null };
      const token = signJwt({ url: `${m[1]}/${op}` }, b.expiresIn ?? 3600);
      return { path: op, error: null, signedURL: `/object/sign/${m[1]}/${op}?token=${token}` };
    });
    return send(res, 200, out);
  }
  if ((m = p.match(/^\/object\/sign\/([^/]+)\/(.+)$/)) && req.method === "GET") {
    const t = verifyJwt(url.searchParams.get("token") ?? "");
    const f = files.get(`${m[1]}/${m[2]}`);
    if (!t || t.url !== `${m[1]}/${m[2]}` || !f) return send(res, 400, { error: "invalid signature" });
    res.writeHead(200, { "content-type": f.type });
    return res.end(f.buf);
  }
  if ((m = p.match(/^\/object\/list\/([^/]+)$/)) && req.method === "POST") {
    const b = JSON.parse((await body(req)).toString() || "{}");
    const prefix = `${m[1]}/${b.prefix ? b.prefix.replace(/\/$/, "") + "/" : ""}`;
    if (!canAccess(claims, m[1], `${b.prefix}/x`)) return send(res, 200, []);
    const out = [...files.entries()].filter(([k]) => k.startsWith(prefix)).map(([k, f]) => ({ name: k.slice(prefix.length), id: k, created_at: f.created_at, metadata: { size: f.buf.length, mimetype: f.type } }));
    return send(res, 200, out.slice(0, b.limit ?? 100));
  }
  if ((m = p.match(/^\/object\/([^/]+)$/)) && req.method === "DELETE") {
    const b = JSON.parse((await body(req)).toString() || "{}");
    const removed = [];
    for (const op of b.prefixes ?? []) {
      if (canAccess(claims, m[1], op) && files.delete(`${m[1]}/${op}`)) removed.push({ name: op });
    }
    return send(res, 200, removed);
  }
  if ((m = p.match(/^\/object\/(?:authenticated\/)?([^/]+)\/(.+)$/))) {
    const [, bucket, op] = m;
    if (!canAccess(claims, bucket, op)) return send(res, 403, { statusCode: "403", error: "Unauthorized", message: "new row violates row-level security policy" });
    if (req.method === "POST" || req.method === "PUT") {
      let buf = await body(req);
      let type = req.headers["content-type"] ?? "application/octet-stream";
      if (type.startsWith("multipart/form-data")) {
        // storage-js sends Blobs as multipart form data (like Supabase Storage accepts).
        const fd = await new Response(buf, { headers: { "content-type": type } }).formData();
        const file = [...fd.values()].find((v) => typeof v === "object");
        if (file) {
          buf = Buffer.from(await file.arrayBuffer());
          type = file.type || "application/octet-stream";
        }
      }
      req.headers["content-type"] = type;
      if (buf.length > 5 * 1024 * 1024) return send(res, 413, { error: "Payload too large" });
      const key = `${bucket}/${op}`;
      if (req.method === "POST" && files.has(key) && req.headers["x-upsert"] !== "true") return send(res, 409, { error: "Duplicate" });
      files.set(key, { buf, type: req.headers["content-type"] ?? "application/octet-stream", created_at: new Date().toISOString() });
      return send(res, 200, { Key: key, Id: crypto.randomUUID(), path: op });
    }
    if (req.method === "GET") {
      const f = files.get(`${bucket}/${op}`);
      if (!f) return send(res, 404, { error: "not_found", message: "Object not found" });
      res.writeHead(200, { "content-type": f.type, "content-length": f.buf.length });
      return res.end(f.buf);
    }
  }
  return send(res, 404, { error: "not_found" });
}

async function proxyRest(req, res, url) {
  const target = `http://127.0.0.1:${REST_PORT}${url.pathname.replace("/rest/v1", "")}${url.search}`;
  const headers = { ...req.headers };
  delete headers.host;
  delete headers["content-length"];
  if (!headers.authorization && headers.apikey) headers.authorization = `Bearer ${headers.apikey}`;
  const b = req.method === "GET" || req.method === "HEAD" ? undefined : await body(req);
  const r = await fetch(target, { method: req.method, headers, body: b });
  const out = Buffer.from(await r.arrayBuffer());
  const h = {};
  r.headers.forEach((v, k) => {
    if (!["content-encoding", "transfer-encoding", "connection"].includes(k)) h[k] = v;
  });
  res.writeHead(r.status, h);
  res.end(out);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  try {
    if (req.method === "OPTIONS") return send(res, 204, undefined, { "access-control-allow-headers": "*", "access-control-allow-methods": "*" });
    if (url.pathname === "/health") return send(res, 200, { ok: true });
    // A training-plan calendar like Runna's, with sessions relative to today (America/Chicago).
    // A recipe page with schema.org Recipe data, like most recipe sites publish.
    if (url.pathname === "/fixtures/recipe.html") {
      const ld = { "@context": "https://schema.org", "@type": "Recipe", name: "Sheet-Pan Chicken Fajitas", recipeYield: ["4", "4 servings"], recipeIngredient: ["1.5 lb chicken breast", "2 bell peppers", "1 onion", "8 small tortillas"], nutrition: { "@type": "NutritionInformation", calories: "480 calories", proteinContent: "42 g", carbohydrateContent: "44 g", fatContent: "14 g", fiberContent: "5 g", sodiumContent: "780 mg" } };
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      return res.end(`<!doctype html><html><head><title>Fajitas</title><script type="application/ld+json">${JSON.stringify(ld)}</script></head><body><h1>Sheet-Pan Chicken Fajitas</h1></body></html>`);
    }
    if (url.pathname === "/fixtures/training.ics") {
      const day = (n) => new Date(Date.now() + n * 86_400_000).toLocaleDateString("en-CA", { timeZone: "America/Chicago" }).replaceAll("-", "");
      const ev = (uid, date, summary, extra = []) => ["BEGIN:VEVENT", `UID:${uid}`, `DTSTART;VALUE=DATE:${date}`, `SUMMARY:${summary}`, ...extra, "END:VEVENT"];
      const ics = [
        "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Fuel test//Training//EN",
        ...ev("t0", day(0), "Upper body strength"),
        ...ev("t1", day(1), "Long Run · 10 mi", ["DESCRIPTION:Easy effort\\, conversational pace"]),
        ...ev("t2", day(2), "Easy Run · 3 mi"),
        ...ev("t3", day(3), "Rest day"),
        "END:VCALENDAR",
      ].join("\r\n");
      res.writeHead(200, { "content-type": "text/calendar; charset=utf-8" });
      return res.end(ics);
    }
    if (url.pathname.startsWith("/rest/v1")) return await proxyRest(req, res, url);
    if (url.pathname.startsWith("/auth/v1")) return await handleAuth(req, res, url);
    if (url.pathname.startsWith("/storage/v1")) return await handleStorage(req, res, url);
    send(res, 404, { error: "not found" });
  } catch (e) {
    console.error("[stack]", e);
    send(res, 500, { error: "gateway error" });
  }
});

// Wait for PostgREST
for (let i = 0; i < 100; i++) {
  try {
    const r = await fetch(`http://127.0.0.1:${REST_PORT}/`);
    if (r.ok) break;
  } catch {
    /* not ready */
  }
  await new Promise((r) => setTimeout(r, 200));
}
server.listen(GATEWAY_PORT, "127.0.0.1", () => console.log(`[stack] Supabase-compatible test stack on http://127.0.0.1:${GATEWAY_PORT}`));
