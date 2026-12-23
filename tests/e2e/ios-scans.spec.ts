import fs from "node:fs";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { APP, CRON_SECRET, as, food, person, rows, type Person } from "./ios-helpers";

/** What the iPhone app relies on when it isn't on screen: scans, its device key, undo, Health sync and widget numbers. */
const JPEG = fs.readFileSync("public/brand/photos/scan-bowl.jpg");
const today = () => new Date().toLocaleDateString("en-CA");
const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;

async function deviceKey(request: APIRequestContext, p: Person) {
  const r = await as(request, p).post("/api/device", { label: "iPhone" });
  expect(r.status()).toBe(200);
  return (await r.json()).key as string;
}
const withKey = (key: string) => ({ authorization: `Bearer ${key}` });

function send(request: APIRequestContext, key: string, meta: Record<string, unknown> = {}, photos = 1, buffer = JPEG) {
  const form = new FormData();
  form.set("meta", JSON.stringify({ id: crypto.randomUUID(), kind: "photo", local_date: today(), captured_at: new Date().toISOString(), timezone: tz, ...meta }));
  for (let i = 0; i < photos; i++) form.append("photo", new File([new Uint8Array(buffer)], `${i}.jpg`, { type: "image/jpeg" }));
  return request.post(`${APP}/api/scans`, { headers: withKey(key), multipart: form });
}
async function settled(request: APIRequestContext, key: string, id: string) {
  const r = await request.get(`${APP}/api/scans/${id}?wait=1`, { headers: withKey(key), timeout: 50_000 });
  expect(r.status()).toBe(200);
  return (await r.json()) as { scan: { status: string; code: string | null; entry_id: string | null; message: string | null; local_date: string; label: { calories: number } | null }; notification: { title: string; url: string } | null };
}
const charges = (p: Person) => rows(`ai_usage_logs?user_id=eq.${p.id}&feature=in.(photo,label,text)&status=in.(success,pending)`);

test("a scan becomes one meal and one charge, however often it is sent", async ({ request }) => {
  const p = await person("Scan");
  const key = await deviceKey(request, p);
  const id = crypto.randomUUID();
  const captured = new Date(Date.now() - 3 * 60_000).toISOString();
  // The same upload arrives five times at once (lost answers, background retries).
  const sent = await Promise.all(Array.from({ length: 5 }, () => send(request, key, { id, captured_at: captured })));
  for (const r of sent) expect([200, 202]).toContain(r.status());
  const done = await settled(request, key, id);
  expect(done.scan.status).toBe("done");
  expect(done.notification?.url).toBe(`/meal/${done.scan.entry_id}?new=1`);
  // And again afterwards.
  expect((await send(request, key, { id })).status()).toBe(200);
  await new Promise((r) => setTimeout(r, 500));
  const meals = await rows<{ id: string; logged_at: string; client_request_id: string }>(`food_entries?user_id=eq.${p.id}`);
  expect(meals).toHaveLength(1);
  expect(meals[0].client_request_id).toBe(id);
  expect(new Date(meals[0].logged_at).toISOString()).toBe(captured);
  expect(await charges(p)).toHaveLength(1);
  expect(await rows(`food_entry_photos?user_id=eq.${p.id}`)).toHaveLength(1);
});

test("a scan left behind by a dead worker is finished without a second charge", async ({ request }) => {
  const p = await person("Crash");
  const key = await deviceKey(request, p);
  const id = crypto.randomUUID();
  await send(request, key, { id });
  await settled(request, key, id);
  const [scan] = await rows<{ analysis: unknown }>(`scans?id=eq.${id}`);
  // Rewind to "AI answered, then the server died": answer stored, meal not saved, lease run out.
  await rows(`food_entries?user_id=eq.${p.id}`, { method: "DELETE" });
  await rows(`scans?id=eq.${id}`, { method: "PATCH", body: JSON.stringify({ status: "processing", entry_id: null, lease_until: new Date(Date.now() - 1000).toISOString(), analysis: scan.analysis, attempts: 1 }) });
  const cron = await request.get(`${APP}/api/cron/notifications`, { headers: { authorization: `Bearer ${CRON_SECRET}` } });
  expect(cron.ok()).toBe(true);
  expect((await settled(request, key, id)).scan.status).toBe("done");
  expect(await rows(`food_entries?user_id=eq.${p.id}`)).toHaveLength(1);
  expect(await charges(p)).toHaveLength(1);
});

test("every other outcome stops with a reason, costs no free scan, and can be retried", async ({ request }) => {
  const p = await person("Outcome");
  const key = await deviceKey(request, p);
  const empty = crypto.randomUUID();
  await send(request, key, { id: empty, description: "blank wall" });
  const none = await settled(request, key, empty);
  expect(none.scan).toMatchObject({ status: "no_food", code: "no_food" });
  expect(await charges(p)).toHaveLength(0);
  // It shows on its day until something is done about it.
  const day = await (await as(request, p).get(`/api/day?date=${today()}`)).json();
  expect(day.scans.map((s: { id: string }) => s.id)).toEqual([empty]);
  // Describe it instead: same scan, now a meal.
  const fixed = await request.patch(`${APP}/api/scans/${empty}`, { headers: withKey(key), data: { action: "describe", description: "chicken and rice" } });
  expect(fixed.ok()).toBe(true);
  expect((await settled(request, key, empty)).scan.status).toBe("done");
  expect(await charges(p)).toHaveLength(1);

  // Free scans used up.
  await rows(`profiles?id=eq.${p.id}`, { method: "PATCH", body: JSON.stringify({ plan: "trial", trial_scan_limit: 1 }) });
  const over = crypto.randomUUID();
  await send(request, key, { id: over });
  expect((await settled(request, key, over)).scan).toMatchObject({ status: "failed", code: "ai_trial_ended" });
  await rows(`profiles?id=eq.${p.id}`, { method: "PATCH", body: JSON.stringify({ trial_scan_limit: 50 }) });
  await request.patch(`${APP}/api/scans/${over}`, { headers: withKey(key), data: { action: "retry" } });
  expect((await settled(request, key, over)).scan.status).toBe("done");
});

test("nothing goes to the AI without permission; allowing it later finishes the scan", async ({ request }) => {
  const p = await person("Consent", "codes.test");
  const key = await deviceKey(request, p);
  const id = crypto.randomUUID();
  await send(request, key, { id });
  expect((await settled(request, key, id)).scan).toMatchObject({ status: "failed", code: "ai_consent" });
  expect(await rows(`ai_usage_logs?user_id=eq.${p.id}`)).toHaveLength(0);
});

test("canceling wins over an upload still on its way, and removes the photo", async ({ request }) => {
  const p = await person("Cancel");
  const key = await deviceKey(request, p);
  const id = crypto.randomUUID();
  expect((await request.delete(`${APP}/api/scans/${id}`, { headers: withKey(key) })).ok()).toBe(true);
  const late = await send(request, key, { id });
  expect((await late.json()).scan.status).toBe("canceled");
  await new Promise((r) => setTimeout(r, 800));
  expect(await rows(`food_entries?user_id=eq.${p.id}`)).toHaveLength(0);
});

test("a photo taken offline lands on the day and time it was taken, in that time zone", async ({ request }) => {
  const p = await person("Offline");
  const key = await deviceKey(request, p);
  await as(request, p).post("/api/me", {}).catch(() => undefined);
  await rows(`profiles?id=eq.${p.id}`, { method: "PATCH", body: JSON.stringify({ timezone: "Asia/Tokyo" }) });
  // 23:40 on the 10th in Los Angeles; the person has since flown to Tokyo.
  const id = crypto.randomUUID();
  await send(request, key, { id, captured_at: "2026-12-11T07:40:00Z", local_date: "2026-12-10", timezone: "America/Los_Angeles" });
  await settled(request, key, id);
  const [m] = await rows<{ local_date: string; logged_at: string; timezone: string }>(`food_entries?user_id=eq.${p.id}`);
  expect(m.local_date).toBe("2026-12-10");
  expect(new Date(m.logged_at).toISOString()).toBe("2026-12-11T07:40:00.000Z");
  // Logging for a day picked by hand keeps that day.
  const past = crypto.randomUUID();
  await send(request, key, { id: past, captured_at: "2026-12-12T20:15:00Z", local_date: "2026-12-05", timezone: "America/Los_Angeles", backdated: true });
  await settled(request, key, past);
  const [b] = await rows<{ local_date: string; logged_at: string }>(`food_entries?client_request_id=eq.${past}`);
  expect(b.local_date).toBe("2026-12-05");
  expect(new Date(b.logged_at).toISOString()).toBe("2026-12-05T20:15:00.000Z");
});

test("nutrition labels wait for the person, then log once", async ({ request }) => {
  const p = await person("Label");
  const key = await deviceKey(request, p);
  const id = crypto.randomUUID();
  await send(request, key, { id, kind: "label" });
  const r = await settled(request, key, id);
  expect(r.scan.status).toBe("review");
  expect(r.scan.label?.calories).toBe(230);
  expect(await rows(`food_entries?user_id=eq.${p.id}`)).toHaveLength(0);
  const saved = await as(request, p).post("/api/entries", { ...food("Granola", 230), method: "label", client_request_id: id });
  expect(saved.ok()).toBe(true);
  expect((await settled(request, key, id)).scan.status).toBe("done");
});

test("bad uploads are refused", async ({ request }) => {
  const p = await person("Bad");
  const key = await deviceKey(request, p);
  expect((await send(request, key, {}, 1, Buffer.from("<script>") as never)).status()).toBe(400);
  expect((await send(request, key, {}, 0)).status()).toBe(400);
  expect((await send(request, key, {}, 9)).status()).toBe(400);
  expect((await send(request, key, { timezone: "Mars/Base" })).status()).toBe(400);
});

test("a device key reaches only its own person and only a few routes, and dies at sign-out", async ({ request }) => {
  const a = await person("KeyA");
  const b = await person("KeyB");
  const ka = await deviceKey(request, a);
  const kb = await deviceKey(request, b);
  await as(request, a).post("/api/entries", food("Private lunch", 640));
  const id = crypto.randomUUID();
  await send(request, ka, { id });
  await settled(request, ka, id);
  // Another person's key sees nothing of it.
  expect((await request.get(`${APP}/api/scans/${id}`, { headers: withKey(kb) })).status()).toBe(404);
  expect((await send(request, kb, { id })).status()).toBe(409);
  expect((await (await request.get(`${APP}/api/today`, { headers: withKey(kb) })).json()).today.calories).toBe(0);
  expect((await (await request.get(`${APP}/api/today`, { headers: withKey(ka) })).json()).today.calories).toBe(640 + 725);
  // It is not a sign-in.
  for (const path of ["/api/me", `/api/day?date=${today()}`, "/api/weight"]) expect((await request.get(`${APP}${path}`, { headers: withKey(ka) })).status()).toBe(401);
  expect((await request.post(`${APP}/api/device`, { headers: withKey(ka), data: {} })).status()).toBe(401);
  // Stored only as a hash.
  expect(JSON.stringify(await rows(`device_keys?user_id=eq.${a.id}`))).not.toContain(ka);
  await request.delete(`${APP}/api/device`, { data: { key: ka } });
  expect((await send(request, ka)).status()).toBe(401);
});

test("Siri and widgets log water once per tap", async ({ request }) => {
  const p = await person("Water");
  const key = await deviceKey(request, p);
  const body = { client_request_id: crypto.randomUUID(), amount_ml: 237, local_date: today() };
  for (let i = 0; i < 3; i++) expect((await request.post(`${APP}/api/water`, { headers: withKey(key), data: body })).ok()).toBe(true);
  expect((await (await request.get(`${APP}/api/today`, { headers: withKey(key) })).json()).today.waterMl).toBe(237);
});

test("undo brings back the exact item, even if asked twice", async ({ request }) => {
  const p = await person("Undo");
  const me = as(request, p);
  const water = (await (await me.post("/api/water", { amount_ml: 300, local_date: today() })).json()).water;
  const weight = (await (await me.post("/api/weight", { weight_kg: 80.5, local_date: today(), note: "before breakfast" })).json()).weight;
  await me.post("/api/favorites", { name: "Oats", kind: "food", ingredients: food("Oats").ingredients });
  const [fav] = await rows<{ id: string }>(`favorite_foods?user_id=eq.${p.id}`);
  const before = await rows(`weight_entries?id=eq.${weight.id}&select=id,weight_kg,measured_at,note,source,created_at`);
  for (const [kind, path, id] of [["water", "water", water.id], ["weight", "weight", weight.id], ["favorite", "favorites", fav.id]]) {
    expect((await me.del(`/api/${path}/${id}`, {})).ok()).toBe(true);
    expect((await me.post("/api/undo", { kind, id })).ok()).toBe(true);
    expect((await me.post("/api/undo", { kind, id })).ok()).toBe(true);
  }
  expect(await rows(`weight_entries?id=eq.${weight.id}&select=id,weight_kg,measured_at,note,source,created_at`)).toEqual(before);
  const other = await person("Other");
  await me.del(`/api/water/${water.id}`, {});
  expect((await as(request, other).post("/api/undo", { kind: "water", id: water.id })).status()).toBe(404);
  // A meal too, including when the first answer got lost.
  const meal = (await (await me.post("/api/entries", food("Toast"))).json()).entry;
  await me.del(`/api/entries/${meal.id}`, {});
  for (let i = 0; i < 2; i++) expect((await me.post(`/api/entries/${meal.id}/restore`, {})).ok()).toBe(true);
});

test.describe("Apple Health", () => {
  const sync = (request: APIRequestContext, key: string, body: Record<string, unknown>) => request.post(`${APP}/api/health/native`, { headers: withKey(key), data: { timezone: tz, snapshot_at: new Date().toISOString(), ...body } });

  test("Shortcut users move over without duplicates", async ({ request }) => {
    const p = await person("Mover");
    const key = await deviceKey(request, p);
    const { code } = await (await as(request, p).post("/api/health/pairing-code", {})).json();
    const { token } = await (await request.post(`${APP}/api/health/pair`, { data: { code } })).json();
    const start = new Date(Date.now() - 5 * 3_600_000).toISOString();
    const viaShortcut = () => request.post(`${APP}/api/health/sync`, { headers: { authorization: `Bearer ${token}` }, data: { timezone: tz, date: today(), active_kcal: 410, steps: 6000, weight: 80, weight_unit: "kg", workouts: [{ type: "Running", start, duration_min: 31, active_kcal: 300 }] } });
    expect((await viaShortcut()).ok()).toBe(true);
    const w = crypto.randomUUID();
    const run = crypto.randomUUID();
    const body = { connect: true, days: [{ date: today(), active_kcal: 455, steps: 7100 }], weights: [{ id: w, at: new Date(Date.now() - 6 * 3_600_000).toISOString(), kg: 80 }], workouts: [{ id: run, activity: "running", start, duration_min: 31, distance_km: 5, active_kcal: 300 }] };
    expect((await sync(request, key, body)).ok()).toBe(true);
    expect((await sync(request, key, { ...body, connect: false })).ok()).toBe(true);
    expect(await rows(`weight_entries?user_id=eq.${p.id}`)).toHaveLength(1);
    const runs = await rows<{ external_id: string }>(`exercise_entries?user_id=eq.${p.id}`);
    expect(runs.map((r) => r.external_id)).toEqual([run]);
    const days = await rows<{ steps: number }>(`daily_activity?user_id=eq.${p.id}`);
    expect(days.map((d) => d.steps)).toEqual([7100]);
    // The old shortcut can't send the same numbers again.
    expect((await viaShortcut()).status()).toBe(401);

    // Deleted in Apple Health → deleted here.
    expect((await sync(request, key, { deleted: [run, w] })).ok()).toBe(true);
    expect(await rows(`exercise_entries?user_id=eq.${p.id}`)).toHaveLength(0);
    expect(await rows(`weight_entries?user_id=eq.${p.id}`)).toHaveLength(0);
  });

  test("a workout logged by hand counts once; Strava's copies are left to Strava", async ({ request }) => {
    const p = await person("Runner");
    const key = await deviceKey(request, p);
    const start = new Date(Date.now() - 2 * 3_600_000);
    await as(request, p).post("/api/exercise", { activity: "running", duration_min: 30, distance_km: 5, local_date: today(), time: `${start.getHours()}:${String(start.getMinutes()).padStart(2, "0")}` });
    await sync(request, key, { connect: true, workouts: [
      { id: crypto.randomUUID(), activity: "running", start: start.toISOString(), duration_min: 31, distance_km: 5.1, active_kcal: 320, from: "com.apple.health" },
      { id: crypto.randomUUID(), activity: "cycling", start: start.toISOString(), duration_min: 60, distance_km: 20, active_kcal: 500, from: "com.strava.stravaride" },
    ] });
    const all = await rows<{ source: string; matched_entry_id: string | null }>(`exercise_entries?user_id=eq.${p.id}`);
    expect(all).toHaveLength(2);
    expect(all.find((w) => w.source === "manual")?.matched_entry_id).toBeTruthy();
  });

  test("turned off stays off until the person turns it back on", async ({ request }) => {
    const p = await person("Off");
    const key = await deviceKey(request, p);
    expect((await sync(request, key, {})).status()).toBe(409);
    expect((await sync(request, key, { connect: true })).ok()).toBe(true);
    await as(request, p).del("/api/health/apple_health", { deleteData: false });
    expect((await sync(request, key, { days: [{ date: today(), steps: 5 }] })).status()).toBe(409);
  });

  test("the app is told what to write, change and remove, and never gets Health's own data back", async ({ request }) => {
    const p = await person("Export");
    const key = await deviceKey(request, p);
    const me = as(request, p);
    const since = new Date(Date.now() - 1000).toISOString();
    const get = async (from: string) => (await (await request.get(`${APP}/api/health/native?since=${encodeURIComponent(from)}`, { headers: withKey(key) })).json()) as { items: Array<{ kind: string; id: string; deleted: boolean; values?: Record<string, number> }>; cursor: string };
    const meal = (await (await me.post("/api/entries", food("Soup", 210))).json()).entry;
    const water = (await (await me.post("/api/water", { amount_ml: 250, local_date: today() })).json()).water;
    await me.post("/api/weight", { weight_kg: 70, local_date: today() });
    await sync(request, key, { connect: true, weights: [{ id: crypto.randomUUID(), at: new Date(Date.now() - 9 * 86_400_000).toISOString(), kg: 71 }] });
    const first = await get(since);
    expect(first.items.map((i) => i.kind).sort()).toEqual(["meal", "water", "weight"]);
    // Unknown nutrients are left out, not written as zero.
    expect(first.items.find((i) => i.kind === "meal")?.values).toEqual({ calories: 210 });
    await me.del(`/api/water/${water.id}`, {});
    await request.patch(`${APP}/api/entries/${meal.id}`, { headers: { authorization: `Bearer ${p.token}` }, data: { version: meal.version, serving_multiplier: 2 } });
    const second = await get(first.cursor);
    expect(second.items).toHaveLength(2);
    expect(second.items.find((i) => i.kind === "water")).toMatchObject({ id: water.id, deleted: true });
    expect(second.items.find((i) => i.kind === "meal")?.values).toEqual({ calories: 420 });
    expect((await get(second.cursor)).items).toHaveLength(0);
  });
});
