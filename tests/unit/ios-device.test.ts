/** The iPhone app's own code: Keychain session, saved data, offline list and crash reports, with stand-ins for the native parts. */
import { QueryClient } from "@tanstack/react-query";
import type { ErrorEvent } from "@sentry/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const keychain = new Map<string, string>();
const files = new Map<string, string>();
let keychainLocked = false;
let diskFull = false;

vi.mock("@/lib/native/native", () => ({
  native: async () => ({
    Secure: {
      get: async ({ key }: { key: string }) => {
        if (keychainLocked) throw new Error("locked");
        return { value: keychain.get(key) ?? null };
      },
      set: async ({ key, value }: { key: string; value: string }) => void keychain.set(key, value),
      remove: async ({ key }: { key: string }) => void keychain.delete(key),
    },
    Store: {
      read: async ({ user, name }: { user: string; name: string }) => ({ value: files.get(`${user}/${name}`) ?? null }),
      write: async ({ user, name, value }: { user: string; name: string; value: string }) => {
        if (diskFull) throw new Error("full");
        files.set(`${user}/${name}`, value);
      },
      remove: async ({ user, name }: { user: string; name: string }) => void files.delete(`${user}/${name}`),
      eraseUser: async ({ user }: { user: string }) => [...files.keys()].filter((k) => k.startsWith(`${user}/`)).forEach((k) => files.delete(k)),
    },
  }),
}));

type Answer = { status: number; body: unknown } | "offline";
let route: (url: string, init: RequestInit) => Answer;
const calls: { url: string; auth: string | null; body: string }[] = [];

const user = { id: "user-1", aud: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "" };
const jwt = (n: number, ttl = 3600) => `${btoa('{"alg":"HS256"}')}.${btoa(JSON.stringify({ sub: user.id, n, exp: Math.floor(Date.now() / 1000) + ttl }))}.sig${n}`.replace(/=/g, "");
const session = (n: number, ttl = 3600) => ({ access_token: jwt(n, ttl), refresh_token: `r${n}`, token_type: "bearer", expires_in: ttl, expires_at: Math.floor(Date.now() / 1000) + ttl, user });

beforeAll(() => {
  vi.stubEnv("NEXT_PUBLIC_NATIVE", "1");
  vi.stubGlobal("navigator", { onLine: true, userAgent: "" });
  const g = globalThis as Record<string, unknown>;
  g.__PE_CONFIG__ = { apiUrl: "https://api.test", supabaseUrl: "https://sb.test", supabaseKey: "k", sentryDsn: "", configuration: "Debug", version: "1.0.0", build: "1", pushEnvironment: "sandbox" };
  g.window ??= new EventTarget();
  g.document ??= Object.assign(new EventTarget(), { visibilityState: "visible" });
  g.localStorage ??= {
    getItem: () => {
      throw new Error("the app must not use localStorage for this");
    },
    setItem: () => {
      throw new Error("the app must not use localStorage for this");
    },
  };
  vi.stubGlobal("fetch", async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push({ url, auth: new Headers(init.headers).get("authorization"), body: String(init.body ?? "") });
    await new Promise((r) => setTimeout(r, 5));
    const a = route(url, init);
    if (a === "offline") throw new TypeError("Load failed");
    return new Response(JSON.stringify(a.body), { status: a.status, headers: { "content-type": "application/json" } });
  });
});
beforeEach(() => {
  vi.resetModules();
  keychain.clear();
  files.clear();
  calls.length = 0;
  keychainLocked = diskFull = false;
});
afterEach(() => vi.useRealTimers());

const refreshes = () => calls.filter((c) => c.url.includes("grant_type=refresh_token")).length;

describe("sign-in session", () => {
  const open = async () => {
    const s = await import("@/lib/native/session");
    const { apiFetch } = await import("@/lib/client/http");
    await s.loadNativeSession();
    return { ...s, apiFetch };
  };
  it("renews an expired token once, however many requests fail together", async () => {
    keychain.set("session", JSON.stringify(session(1)));
    route = (url, init) => {
      if (url.includes("grant_type=refresh_token")) return { status: 200, body: session(2) };
      return new Headers(init.headers).get("authorization") === `Bearer ${jwt(2)}` || new Headers(init.headers).get("authorization")?.endsWith("sig2") ? { status: 200, body: {} } : { status: 401, body: {} };
    };
    const { apiFetch, nativeSession } = await open();
    const all = await Promise.all(Array.from({ length: 8 }, (_, i) => apiFetch(`/api/x${i}`)));
    expect(all.map((r) => r.status)).toEqual(Array(8).fill(200));
    expect(refreshes()).toBe(1);
    expect(nativeSession()).toEqual({ state: "in", userId: "user-1" });
    expect(JSON.parse(keychain.get("session")!).refresh_token).toBe("r2");
  });
  it("stays signed in when the sign-in server is unreachable or in trouble", async () => {
    for (const answer of ["offline", { status: 500, body: {} }, { status: 429, body: {} }] as Answer[]) {
      vi.resetModules();
      keychain.set("session", JSON.stringify(session(1)));
      route = (url) => (url.includes("grant_type=refresh_token") ? answer : { status: 401, body: {} });
      const { apiFetch, nativeSession } = await open();
      await expect(apiFetch("/api/x")).rejects.toThrow("Couldn't check your sign-in.");
      expect(nativeSession().state).toBe("in");
      expect(keychain.has("session")).toBe(true);
    }
  }, 120_000);
  it("signs out when the server says the session is over", async () => {
    keychain.set("session", JSON.stringify(session(1)));
    route = (url) => (url.includes("grant_type=refresh_token") ? { status: 400, body: { code: "refresh_token_not_found", error_code: "refresh_token_not_found", msg: "Invalid Refresh Token" } } : { status: 401, body: {} });
    const { apiFetch, nativeSession } = await open();
    expect((await apiFetch("/api/x")).status).toBe(401);
    expect(nativeSession().state).toBe("out");
    expect(keychain.has("session")).toBe(false);
  });
  it("doesn't treat a locked Keychain as signed out", async () => {
    keychainLocked = true;
    const { nativeSession } = await open();
    expect(nativeSession().state).toBe("error");
  });
});

describe("saved Home, Progress and meals", () => {
  it("is restored only for the same person", async () => {
    const { restoreSaved, snapshotForSaving } = await import("@/lib/native/cache");
    const a = new QueryClient();
    a.setQueryData(["day", "2026-12-22"], { eaten: 515 });
    a.setQueryData(["coach", "chat"], { private: "chat" });
    const raw = snapshotForSaving(a, "user-1");
    expect(raw).not.toContain("private");
    const b = new QueryClient();
    expect(restoreSaved(b, "user-2", raw)).toBe(false);
    expect(b.getQueryData(["day", "2026-12-22"])).toBeUndefined();
    expect(restoreSaved(b, "user-1", raw)).toBe(true);
    expect(b.getQueryData(["day", "2026-12-22"])).toEqual({ eaten: 515 });
  });
  it("ignores damaged or very old copies", async () => {
    const { restoreSaved, snapshotForSaving } = await import("@/lib/native/cache");
    const old = JSON.parse(snapshotForSaving(new QueryClient(), "user-1"));
    old.savedAt -= 31 * 86_400_000;
    for (const raw of [null, "", "{", "[]", JSON.stringify(old)]) expect(restoreSaved(new QueryClient(), "user-1", raw)).toBe(false);
  });
  it("is gone for good after erasing, even with a save under way", async () => {
    const { eraseSavedData, keepSaved } = await import("@/lib/native/cache");
    const c = new QueryClient();
    keepSaved(c, "user-1");
    c.setQueryData(["day", "d"], { eaten: 1 });
    Object.assign(document, { visibilityState: "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
    await eraseSavedData("user-1");
    await new Promise((r) => setTimeout(r, 1200));
    expect([...files.keys()]).toEqual([]);
  });
});

describe("offline list", () => {
  const open = async () => {
    const o = await import("@/lib/client/outbox");
    keychain.set("session", JSON.stringify(session(1)));
    await (await import("@/lib/native/session")).loadNativeSession();
    return o;
  };
  const food = (id: string) => ({ client_request_id: id, name: id });
  it("keeps food logged without a connection, across restarts, and sends each once", async () => {
    route = () => "offline";
    let o = await open();
    await o.setOutboxOwner("user-1");
    expect(await o.postOrQueue("/api/entries", food("a"), { label: "a" })).toEqual({ queued: true });
    expect(await o.postOrQueue("/api/entries", food("b"), { label: "b" })).toEqual({ queued: true });
    vi.resetModules(); // the app is closed and opened again
    o = await open();
    await o.setOutboxOwner("user-1");
    expect(o.outboxItems().map((i) => i.label)).toEqual(["a", "b"]);
    calls.length = 0;
    route = () => ({ status: 200, body: { entry: {} } });
    const [first, second] = await Promise.all([o.flushOutbox(), o.flushOutbox()]);
    expect(first.sent + second.sent).toBe(2);
    expect(calls.filter((c) => c.url.endsWith("/api/entries")).map((c) => JSON.parse(c.body).client_request_id)).toEqual(["a", "b"]);
    expect(o.outboxItems()).toEqual([]);
    expect(JSON.parse(files.get("user-1/outbox")!)).toEqual([]);
  });
  it("resends with the same id when the answer was lost, so the server can ignore the repeat", async () => {
    route = () => "offline";
    const o = await open();
    await o.setOutboxOwner("user-1");
    await o.postOrQueue("/api/entries", food("a"), { label: "a" });
    await o.flushOutbox();
    expect(o.outboxItems()[0].attempts).toBe(1);
    const ids = calls.filter((c) => c.url.endsWith("/api/entries")).map((c) => JSON.parse(c.body).client_request_id);
    expect(new Set(ids)).toEqual(new Set(["a"]));
  });
  it("never sends one person's food from another person's account", async () => {
    route = () => "offline";
    const o = await open();
    await o.setOutboxOwner("user-1");
    await o.postOrQueue("/api/entries", food("a"), { label: "a" });
    await o.setOutboxOwner("user-2");
    route = () => ({ status: 200, body: {} });
    calls.length = 0;
    expect((await o.flushOutbox()).sent).toBe(0);
    expect(calls).toHaveLength(0);
    await o.setOutboxOwner("user-1");
    expect(o.outboxItems()).toHaveLength(1);
  });
  it("keeps the time it was logged, in the person's own time zone", async () => {
    route = () => "offline";
    const o = await open();
    await o.setOutboxOwner("user-1");
    o.setOutboxZone("Asia/Tokyo");
    await o.postOrQueue("/api/water", food("a"), { label: "a" });
    await o.postOrQueue("/api/weight", { ...food("b"), time: "07:15" }, { label: "b" });
    const now = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
    const times = o.outboxItems().map((i) => (i.json as { time: string }).time);
    expect(times[0].slice(0, 2)).toBe(now.slice(0, 2));
    expect(times[1]).toBe("07:15");
  });
  it("something taken back before it was sent never reaches the server, unless undone", async () => {
    route = () => "offline";
    const o = await open();
    await o.setOutboxOwner("user-1");
    await o.postOrQueue("/api/water", food("glass"), { label: "glass" });
    const item = await o.takeBack("glass");
    expect(item?.label).toBe("glass");
    expect(JSON.parse(files.get("user-1/outbox")!)).toEqual([]);
    expect(await o.takeBack("glass")).toBeNull();
    await o.putBack(item!);
    expect(o.outboxItems()).toHaveLength(1);
  });
  it("never says saved before it knows whose list it is", async () => {
    route = () => "offline";
    const o = await open();
    await expect(o.postOrQueue("/api/entries", food("a"), { label: "a" })).rejects.toThrow(/Couldn't save/);
  });
  it("says so when it can't save", async () => {
    route = () => "offline";
    const o = await open();
    await o.setOutboxOwner("user-1");
    diskFull = true;
    await expect(o.postOrQueue("/api/entries", food("a"), { label: "a" })).rejects.toThrow(/Couldn't save/);
    expect(o.outboxItems()).toEqual([]);
  });
});

describe("crash reports", () => {
  it("contain no meals, emails, tokens, addresses or clicks", async () => {
    const { cleanReport } = await import("@/lib/client/crash");
    const secret = /salad|sam@|eyJ|182|token|\/meal|clicked|10\.0/i;
    const out = cleanReport({
      type: undefined,
      event_id: "abc",
      message: "salad for sam@example.com",
      user: { id: "u", email: "sam@example.com", ip_address: "10.0.0.1" },
      request: { url: "https://x/meal/1?token=eyJ" },
      breadcrumbs: [{ message: "clicked salad" }],
      extra: { weight: 182 },
      contexts: { state: { meal: "salad" } },
      tags: { meal: "salad" },
      exception: {
        values: [
          { type: "Error", value: "salad 182 lb" },
          { type: "TypeError", value: "undefined is not an object (evaluating 'salad.name') at sam@example.com /meal/182", stacktrace: { frames: [{ filename: "capacitor://localhost/_next/a.js?token=eyJ", function: "render", lineno: 4, vars: { food: "salad" } }] } },
        ],
      },
    } as unknown as ErrorEvent);
    expect(JSON.stringify(out)).not.toMatch(secret);
    expect(out.exception?.values?.[1].type).toBe("TypeError");
    expect(out.exception?.values?.[1].stacktrace?.frames?.[0]).toMatchObject({ filename: "capacitor://localhost/_next/a.js", function: "render", lineno: 4 });
  });
});
