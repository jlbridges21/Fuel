import crypto from "node:crypto";
import http from "node:http";
import http2 from "node:http2";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ApnsConnection } from "@/lib/apns";
import { verifyFreshAppleIdentity } from "@/lib/apple";
import { signEs256 } from "@/lib/jwt";

const rsa = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const other = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const ec = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
const pem = ec.privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const sha = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
const NONCE = "a-long-enough-raw-nonce";

function identity(claims: Record<string, unknown> = {}, key = rsa.privateKey, header: Record<string, unknown> = {}) {
  const now = Math.floor(Date.now() / 1000);
  const data = `${b64({ alg: "RS256", kid: "k1", ...header })}.${b64({ iss: "https://appleid.apple.com", aud: "com.pointandeat.app", sub: "me", nonce: sha(NONCE), iat: now, exp: now + 600, ...claims })}`;
  return `${data}.${crypto.sign("RSA-SHA256", Buffer.from(data), key).toString("base64url")}`;
}

let appleServer: http.Server;
let push: http2.Http2Server;
let answers: Record<string, { status: number; reason?: string }[]>;
let seen: { path: string; headers: http2.IncomingHttpHeaders; body: string }[];

beforeAll(async () => {
  appleServer = http.createServer((_, res) => res.end(JSON.stringify({ keys: [{ ...rsa.publicKey.export({ format: "jwk" }), kid: "k1", alg: "RS256" }] })));
  await new Promise<void>((r) => appleServer.listen(0, "127.0.0.1", r));
  push = http2.createServer();
  push.on("stream", (stream, headers) => {
    let body = "";
    stream.on("data", (d) => (body += d));
    stream.on("end", () => {
      const p = String(headers[":path"]);
      seen.push({ path: p, headers, body });
      const env = p.startsWith("/sandbox") ? "sandbox" : "production";
      const a = answers[env]?.shift() ?? { status: 200 };
      stream.respond({ ":status": a.status });
      stream.end(a.reason ? JSON.stringify({ reason: a.reason }) : "");
    });
  });
  await new Promise<void>((r) => push.listen(0, "127.0.0.1", r));
  process.env.APPLE_ID_BASE_URL = `http://127.0.0.1:${(appleServer.address() as AddressInfo).port}`;
  process.env.APNS_BASE_URL = `http://127.0.0.1:${(push.address() as AddressInfo).port}`;
  process.env.APPLE_TEAM_ID = "TEAM";
  process.env.APNS_KEY_ID = "KEY";
  process.env.APNS_PRIVATE_KEY = pem.replace(/\n/g, "\\n");
});
afterAll(() => {
  appleServer.close();
  push.close();
});
beforeEach(() => {
  answers = {};
  seen = [];
});

describe("re-authenticating with Apple", () => {
  it("accepts a fresh token for this person and this request", async () => {
    expect(await verifyFreshAppleIdentity(identity(), NONCE, "me")).toBe(true);
  });
  it("refuses everything else", async () => {
    const now = Math.floor(Date.now() / 1000);
    const bad = {
      "another person": identity({ sub: "someone-else" }),
      "another app": identity({ aud: "com.other.app" }),
      "another issuer": identity({ iss: "https://evil.example" }),
      "a replayed nonce": identity({ nonce: sha("some other request nonce") }),
      "a raw nonce": identity({ nonce: NONCE }),
      "an old token": identity({ iat: now - 3600 }),
      "an expired token": identity({ exp: now - 1 }),
      "a forged signature": identity({}, other.privateKey),
      "no algorithm": identity({}, rsa.privateKey, { alg: "none" }),
      nonsense: "not-a-token",
    };
    for (const [why, token] of Object.entries(bad)) expect(await verifyFreshAppleIdentity(token, NONCE, "me"), why).toBe(false);
  });
  it("signs with a key Apple can check", () => {
    const [h, p, s] = signEs256(pem, { kid: "KEY" }, { iss: "TEAM" }).split(".");
    expect(crypto.verify("sha256", Buffer.from(`${h}.${p}`), { key: ec.publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(s, "base64url"))).toBe(true);
  });
});

describe("Apple push", () => {
  const msg = { title: "T", body: "B", url: "/log" };
  const deliver = async (env: "sandbox" | "production") => {
    const c = new ApnsConnection();
    try {
      return await c.deliver("ab12", env, msg, 60);
    } finally {
      c.close();
    }
  };
  it("sends to the token's environment, for our app", async () => {
    expect(await deliver("production")).toEqual({ ok: true, environment: "production" });
    expect(seen).toHaveLength(1);
    expect(seen[0].path).toMatch(/\/3\/device\/ab12$/);
    expect(seen[0].headers["apns-topic"]).toBe("com.pointandeat.app");
    expect(JSON.parse(seen[0].body)).toEqual({ aps: { alert: { title: "T", body: "B" }, sound: "default" }, url: "/log" });
  });
  it("tries the other environment before giving up on a token", async () => {
    answers = { sandbox: [{ status: 400, reason: "BadDeviceToken" }] };
    expect(await deliver("sandbox")).toEqual({ ok: true, environment: "production" });
    answers = { sandbox: [{ status: 400, reason: "BadDeviceToken" }], production: [{ status: 400, reason: "BadDeviceToken" }] };
    expect(await deliver("sandbox")).toMatchObject({ ok: false, gone: true });
  });
  it("drops a token only when Apple says it's gone", async () => {
    answers = { production: [{ status: 410, reason: "Unregistered" }] };
    expect(await deliver("production")).toMatchObject({ ok: false, gone: true });
    for (const a of [{ status: 500, reason: "InternalServerError" }, { status: 429, reason: "TooManyRequests" }, { status: 403, reason: "InvalidProviderToken" }]) {
      answers = { production: [a] };
      expect(await deliver("production"), a.reason).toMatchObject({ ok: false, gone: false });
    }
  });
  it("renews an expired provider token once", async () => {
    answers = { production: [{ status: 403, reason: "ExpiredProviderToken" }] };
    expect((await deliver("production")).ok).toBe(true);
    expect(seen).toHaveLength(2);
  });
});
