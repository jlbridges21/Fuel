import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { aiLimitMessage } from "@/lib/ai-limit-text";
import { APP_ORIGIN, bearerToken, corsHeaders, isAppOrigin } from "@/lib/app-origin";
import { getLegal } from "@/lib/site/content";
import { authCodeError, cleanCode } from "@/lib/client/auth-code";
import { resolveAppLink } from "@/lib/native/links";
import { compareVersions, updateState } from "@/lib/version";

describe("6-digit email codes", () => {
  it("accepts a code however it was pasted", () => {
    expect(cleanCode("123456")).toBe("123456");
    expect(cleanCode("123 456")).toBe("123456");
    expect(cleanCode(" 123-456 ")).toBe("123456");
    expect(cleanCode("Your Point & Eat code is 048213. It works for 1 hour.")).toBe("048213");
    expect(cleanCode("12a3")).toBe("123");
    expect(cleanCode("1234567890")).toHaveLength(6);
  });
  it("tells wrong and expired codes apart", () => {
    const now = Date.now();
    const refused = { code: "otp_expired", status: 403 };
    expect(authCodeError(refused, now - 60_000, now)).toMatch(/isn't right/);
    expect(authCodeError(refused, now - 61 * 60_000, now)).toMatch(/expired/);
    expect(authCodeError(refused, null, now)).toMatch(/isn't right/);
    expect(authCodeError({ status: 429 }, now, now)).toMatch(/Too many tries/);
    expect(authCodeError({ message: "Failed to fetch" }, now, now)).toMatch(/connection/);
  });
});

describe("app access to the API", () => {
  it("allows only the app's own origin", () => {
    const prod = { NODE_ENV: "production", APP_TEST_ORIGIN: "http://localhost:3200" };
    expect(isAppOrigin(APP_ORIGIN, prod)).toBe(true);
    for (const o of ["https://evil.example", "http://localhost", "capacitor://localhost.evil", "null", "", null, "http://localhost:3200"]) expect(isAppOrigin(o, prod)).toBe(false);
    expect(isAppOrigin("http://localhost:3200", { NODE_ENV: "development", APP_TEST_ORIGIN: "http://localhost:3200" })).toBe(true);
  });
  it("never allows cookies across origins", () => {
    const h = corsHeaders(APP_ORIGIN);
    expect(h["Access-Control-Allow-Origin"]).toBe(APP_ORIGIN);
    expect(Object.keys(h).map((k) => k.toLowerCase())).not.toContain("access-control-allow-credentials");
  });
  it("reads only a well-formed bearer token", () => {
    expect(bearerToken("Bearer aa.bb.cc")).toBe("aa.bb.cc");
    for (const h of [null, "", "Bearer ", "Bearer abc", "Basic aa.bb.cc", "Bearer aa.bb.cc extra"]) expect(bearerToken(h)).toBeNull();
  });
});

describe("links into the app", () => {
  const web = "https://app.pointandeat.com";
  it("opens bundled pages in the app and everything else outside it", () => {
    expect(resolveAppLink("/progress?tab=weight", web)).toEqual({ kind: "app", path: "/progress?tab=weight" });
    expect(resolveAppLink("/meal/abc?new=1", web)).toEqual({ kind: "app", path: "/meal?new=1&id=abc" });
    expect(resolveAppLink(`${web}/`, web)).toEqual({ kind: "app", path: "/" });
    expect(resolveAppLink("/admin/ops", web).kind).toBe("web");
    expect(resolveAppLink("https://example.com/x", web).kind).toBe("web");
  });
  it("refuses unsafe links", () => {
    for (const l of ["javascript:alert(1)", "http://example.com", "file:///etc/passwd", "data:text/html,x"]) expect(resolveAppLink(l, web).kind).toBe("none");
  });
});

describe("app updates", () => {
  it("compares versions by number", () => {
    expect(compareVersions("1.10.0", "1.9.9")).toBeGreaterThan(0);
    expect(compareVersions("1.0", "1.0.0")).toBe(0);
  });
  it("requires, recommends or allows", () => {
    expect(updateState("1.0.0", { minVersion: "1.1.0" })).toBe("required");
    expect(updateState("1.1.0", { minVersion: "1.1.0", recommendedVersion: "1.2.0" })).toBe("recommended");
    expect(updateState("1.2.0", { minVersion: "1.1.0", recommendedVersion: "1.2.0" })).toBe("ok");
  });
  it("never locks anyone out because of a bad answer", () => {
    for (const r of [null, undefined, {}, { minVersion: "" }, { minVersion: "latest" }, { minVersion: 9 }, { minVersion: "9.0.0; drop" }]) expect(updateState("1.0.0", r as never)).toBe("ok");
    expect(updateState("unknown", { minVersion: "9.0.0" })).toBe("ok");
  });
});

describe("AI limit message", () => {
  it("says when it resets and what still works", () => {
    const m = aiLimitMessage("2027-01-01T00:00:00Z");
    expect(m).toMatch(/January 1 \(UTC\)/);
    expect(m).toMatch(/[Ss]earch, barcode, favorites and manual logging still work/);
  });
});

describe("legal text", () => {
  const root = process.cwd();
  const files = fs.readdirSync(path.join(root, "src/content/legal")).map((f) => [f, getLegal(f.replace(/\.md$/, ""))] as const);
  it("has no placeholders, notes to lawyers or referral promises", () => {
    for (const [name, text] of files) {
      expect(text, name).not.toMatch(/\[[^\]]*\](?!\()/); // a bracket that isn't a link
      expect(text, name).not.toMatch(/attorney:|attorney note|TODO|TBD|referral|refer a friend|_{4,}/i);
      if (/^(privacy|terms|consumer-health)/.test(name)) expect(text, name).toContain("Point & Eat, LLC");
      expect(text, name).not.toMatch(/\bFuel\b/);
      if (name !== "disclaimer.md") expect(text, name).toContain(name === "privacy.md" ? "Effective December 23, 2026. Version 1.1" : "December 14, 2026"); // the disclaimer page adds its own date
    }
  });
  it("gives the same photo deletion time as the cleanup job", () => {
    // The database sets each photo's expiry; the cleanup job deletes what has expired.
    expect(fs.readFileSync(path.join(root, "supabase/migrations/20261127000001_init.sql"), "utf8")).toMatch(/expires_at\s+timestamptz not null default \(now\(\) \+ interval '90 days'\)/);
    const privacy = files.find(([f]) => f === "privacy.md")![1];
    expect(privacy).toMatch(/90 days/);
    for (const [name, text] of files) expect(text, name).not.toMatch(/\b(14|30|60)[ -]days?\b[^.\n]*photo|photo[^.\n]*\b(14|30|60)[ -]days?\b/i);
  });
  it("names every service that receives data", () => {
    const privacy = files.find(([f]) => f === "privacy.md")![1];
    for (const s of ["Anthropic", "OpenAI", "Supabase", "Vercel", "Resend", "RevenueCat", "Sentry", "Apple"]) expect(privacy, s).toContain(s);
  });
});
