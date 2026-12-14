#!/usr/bin/env node
// Backfill product events for the admin dashboards from existing data.
//
//   node scripts/backfill-events.mjs              # dry run: counts only, writes nothing
//   node scripts/backfill-events.mjs --confirm    # write the missing events
//   node scripts/backfill-events.mjs --only=signed_up,scans,meals [--confirm]
//
// Reads NEXT_PUBLIC_SUPABASE_URL (or SUPABASE_URL) and SUPABASE_SECRET_KEY (or
// SUPABASE_SERVICE_ROLE_KEY) from the environment, falling back to .env.local.
// Works against local or production. Idempotent: every event has a dedupe key
//   signed_up:<user id>  ·  scan:<ai_usage_logs.request_id>  ·  meal:<food_entries.id>
// and existing keys are skipped, so running it twice changes nothing.
//
// Privacy: from food_entries it reads only id, user_id, created_at and method
// (never what was eaten). Scans come from ai_usage_logs (photo/label/text,
// status success), numbered per user in created_at order.
import { createClient } from "@supabase/supabase-js";
import fs from "node:fs";
import path from "node:path";

const PAGE = 1000;
const KEY_CHUNK = 200;

const args = process.argv.slice(2);
const confirm = args.includes("--confirm");
const onlyArg = args.find((a) => a.startsWith("--only="));
const only = onlyArg ? new Set(onlyArg.slice(7).split(",").map((s) => s.trim())) : null;
const wanted = (k) => !only || only.has(k);

function loadEnvFile(file) {
  try {
    for (const line of fs.readFileSync(file, "utf8").split("\n")) {
      const t = line.trim();
      if (!t || t.startsWith("#") || !t.includes("=")) continue;
      const k = t.slice(0, t.indexOf("=")).trim();
      let v = t.slice(t.indexOf("=") + 1).trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
      if (!(k in process.env)) process.env[k] = v;
    }
  } catch {
    /* no file */
  }
}
loadEnvFile(path.resolve(process.cwd(), ".env.local"));

const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SECRET_KEY (env or .env.local).");
  process.exit(1);
}
const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

console.log(`${confirm ? "WRITING to" : "DRY RUN against"} ${new URL(url).host}${confirm ? "" : " (add --confirm to write)"}`);

/** Page through a query builder factory (ordered) with .range(). */
async function* pages(build) {
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build().range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    if (!data?.length) return;
    yield data;
    if (data.length < PAGE) return;
  }
}

/** Which of these dedupe keys already exist? */
async function existingKeys(keys) {
  const found = new Set();
  for (let i = 0; i < keys.length; i += KEY_CHUNK) {
    const chunk = keys.slice(i, i + KEY_CHUNK);
    const { data, error } = await db.from("events").select("dedupe_key").in("dedupe_key", chunk);
    if (error) throw new Error(error.message);
    for (const r of data ?? []) found.add(r.dedupe_key);
  }
  return found;
}

/** Insert rows whose dedupe key is new. Returns how many were (or would be) inserted. */
async function insertMissing(rows) {
  if (!rows.length) return 0;
  const have = await existingKeys(rows.map((r) => r.dedupe_key));
  const fresh = rows.filter((r) => !have.has(r.dedupe_key));
  if (!confirm || !fresh.length) return fresh.length;
  let inserted = 0;
  for (let i = 0; i < fresh.length; i += 500) {
    const batch = fresh.slice(i, i + 500);
    const { error } = await db.from("events").insert(batch);
    if (!error) {
      inserted += batch.length;
      continue;
    }
    if (error.code !== "23505") throw new Error(error.message);
    // Someone wrote one of these meanwhile: fall back to one by one.
    for (const row of batch) {
      const { error: e } = await db.from("events").insert(row);
      if (!e) inserted++;
      else if (e.code !== "23505") throw new Error(e.message);
    }
  }
  return inserted;
}

async function backfillSignups() {
  let seen = 0;
  let added = 0;
  for await (const rows of pages(() => db.from("profiles").select("id, created_at").order("id"))) {
    seen += rows.length;
    added += await insertMissing(
      rows.map((p) => ({ user_id: p.id, name: "signed_up", props: {}, source: "backfill", occurred_at: p.created_at, dedupe_key: `signed_up:${p.id}` })),
    );
  }
  return { seen, added };
}

async function backfillScans() {
  let seen = 0;
  let added = 0;
  const counter = new Map();
  for await (const rows of pages(() =>
    db
      .from("ai_usage_logs")
      .select("id, user_id, request_id, feature, created_at")
      .in("feature", ["photo", "label", "text"])
      .eq("status", "success")
      .not("user_id", "is", null)
      .order("user_id")
      .order("created_at")
      .order("id"),
  )) {
    seen += rows.length;
    const events = rows.map((r) => {
      const n = (counter.get(r.user_id) ?? 0) + 1;
      counter.set(r.user_id, n);
      return {
        user_id: r.user_id,
        name: "scan_completed",
        props: { feature: r.feature, scan_number: n, success: true },
        source: "backfill",
        occurred_at: r.created_at,
        dedupe_key: `scan:${r.request_id}`,
      };
    });
    added += await insertMissing(events);
  }
  return { seen, added };
}

async function backfillMeals() {
  let seen = 0;
  let added = 0;
  // Only id, user_id, created_at, method — never what was eaten.
  for await (const rows of pages(() => db.from("food_entries").select("id, user_id, created_at, method").order("id"))) {
    seen += rows.length;
    added += await insertMissing(
      rows.map((f) => ({ user_id: f.user_id, name: "meal_logged", props: { method: f.method }, source: "backfill", occurred_at: f.created_at, dedupe_key: `meal:${f.id}` })),
    );
  }
  return { seen, added };
}

const jobs = [
  ["signed_up", "signed_up from profiles.created_at", backfillSignups],
  ["scans", "scan_completed from ai_usage_logs", backfillScans],
  ["meals", "meal_logged from food_entries (timestamp + method only)", backfillMeals],
];

try {
  for (const [name, label, run] of jobs) {
    if (!wanted(name)) continue;
    const { seen, added } = await run();
    console.log(`${label}: ${seen} source rows, ${added} ${confirm ? "inserted" : "would be inserted"}`);
  }
  console.log(confirm ? "Done." : "Dry run finished. Nothing was written.");
} catch (e) {
  console.error("Backfill failed:", e instanceof Error ? e.message : e);
  process.exit(1);
}
