import fs from "node:fs";
import type { APIRequestContext } from "@playwright/test";

/** Helpers for the iPhone foundation tests. Everything here talks to the local stack only. */
export const PASSWORD = "testpass123";
export const APP = "http://localhost:3100";
export const STACK = `http://127.0.0.1:${process.env.FUEL_STACK_PORT ?? 54321}`;
const env = Object.fromEntries(
  fs
    .readFileSync(".env.e2e", "utf8")
    .split("\n")
    .filter((l) => /^\w+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]),
);
export const ANON = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
export const CRON_SECRET = env.CRON_SECRET;
const SERVICE = env.SUPABASE_SERVICE_ROLE_KEY;

export const uniq = (name: string, domain = "codes.test") => `${name.toLowerCase()}-${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}@${domain}`;

export async function test(path: string) {
  const r = await fetch(`${STACK}/test/${path}`);
  return { status: r.status, body: await r.json() };
}
export async function mailCode(kind: "signup" | "recovery", email: string): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const r = await test(`mailbox?kind=${kind}&email=${encodeURIComponent(email)}`);
    if (r.status === 200) return r.body.code;
    await new Promise((x) => setTimeout(x, 250));
  }
  throw new Error(`No ${kind} code for ${email}`);
}

/** Direct access to the local database, to check what is really stored. */
export async function rows<T = Record<string, unknown>>(query: string, init: RequestInit = {}): Promise<T[]> {
  const r = await fetch(`${STACK}/rest/v1/${query}`, { ...init, headers: { apikey: SERVICE, authorization: `Bearer ${SERVICE}`, "content-type": "application/json", prefer: "return=representation", ...init.headers } });
  if (!r.ok) throw new Error(`${query}: ${r.status} ${await r.text()}`);
  return r.json();
}

export interface Person {
  id: string;
  email: string;
  token: string;
}
/** A signed-in person, the way the app has one: an access token. Addresses outside @codes.test have allowed AI. */
export async function person(name: string, domain = "fuel.test"): Promise<Person> {
  const email = uniq(name, domain);
  const post = (path: string, body: unknown) => fetch(`${STACK}/auth/v1/${path}`, { method: "POST", headers: { apikey: ANON, "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());
  let s = await post("signup", { email, password: PASSWORD, data: { display_name: name } });
  if (!s.access_token) s = await post("verify", { type: "email", email, token: await mailCode("signup", email) });
  if (!s.access_token) throw new Error(`Couldn't create ${email}: ${JSON.stringify(s)}`);
  return { id: s.user.id, email, token: s.access_token };
}
/** Calls our API as the app does: token, no cookies. */
export const as = (request: APIRequestContext, p: Person | null) => {
  const headers = p ? { authorization: `Bearer ${p.token}` } : undefined;
  return {
    get: (path: string) => request.get(`${APP}${path}`, { headers }),
    post: (path: string, data: unknown) => request.post(`${APP}${path}`, { headers, data }),
    put: (path: string, data: unknown) => request.put(`${APP}${path}`, { headers, data }),
    del: (path: string, data: unknown) => request.delete(`${APP}${path}`, { headers, data }),
  };
};
export const food = (name: string, calories = 100) => ({
  client_request_id: crypto.randomUUID(),
  name,
  method: "manual",
  local_date: new Date().toLocaleDateString("en-CA"),
  ingredients: [{ name, quantity: 1, unit: "serving", grams: null, calories, protein_g: null, carbs_g: null, fat_g: null, fiber_g: null, sugar_g: null, sat_fat_g: null, sodium_mg: null, cholesterol_mg: null, source: "user" }],
});
export const say = (text: string) => ({ text, method: "text", client_request_id: crypto.randomUUID(), local_date: new Date().toLocaleDateString("en-CA") });
