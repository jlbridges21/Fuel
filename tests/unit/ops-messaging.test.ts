import { describe, expect, it } from "vitest";
import { blocksSchema, type Block } from "@/lib/ops/messaging/blocks";
import { countExclusions, decideGate, estimateFromRow, exclusionFor, inAllowedWindow, nextAllowedTime, wallTime, zonedToUtc, type RecipientFlags } from "@/lib/ops/messaging/gate-math";
import { applyMerge, firstNameOf, mergeTagsIn, mergeValuesFor } from "@/lib/ops/messaging/merge";
import { MissingPostalAddressError, POSTAL_PLACEHOLDER, renderEmail, safeUrl } from "@/lib/ops/messaging/render";
import { addressOf, tagValue } from "@/lib/ops/messaging/resend";
import { svixSign, verifySvix } from "@/lib/ops/messaging/svix";
import { signToken, verifyToken } from "@/lib/ops/messaging/tokens";

const U1 = "11111111-1111-4111-8111-111111111111";
const M1 = "22222222-2222-4222-8222-222222222222";

describe("merge tags", () => {
  it("replaces values and uses fallbacks for missing or empty values", () => {
    expect(applyMerge("Hi {{first_name|there}}!", { first_name: "Sam" }, { html: false })).toBe("Hi Sam!");
    expect(applyMerge("Hi {{first_name|there}}!", { first_name: "" }, { html: false })).toBe("Hi there!");
    expect(applyMerge("Hi {{ first_name | there }}!", {}, { html: false })).toBe("Hi there!");
    expect(applyMerge("{{unknown}}x", {}, { html: false })).toBe("x");
    expect(applyMerge("{{scans_used}} scans", { scans_used: 0 }, { html: false })).toBe("0 scans");
  });

  it("HTML-escapes literal text, values and fallbacks", () => {
    const out = applyMerge("<b>{{first_name|<i>}}</b> & co", { first_name: '<script>alert("x")</script>' }, { html: true });
    expect(out).toBe("&lt;b&gt;&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;&lt;/b&gt; &amp; co");
    expect(applyMerge("{{first_name|<i>}}", {}, { html: true })).toBe("&lt;i&gt;");
  });

  it("lists tags and builds values from facts", () => {
    expect(mergeTagsIn("{{a}} {{B|x}} {{a}}")).toEqual(["a", "b"]);
    const v = mergeValuesFor({ display_name: "Sam Rivera", scans_used: 3, plan: "annual" }, { appUrl: "https://app.example.com/", vars: { scans_used: 9 } });
    expect(v.first_name).toBe("Sam");
    expect(v.scans_used).toBe(9);
    expect(v.plan).toBe("Annual");
    expect(v.app_url).toBe("https://app.example.com");
    expect(v.download_url).toBe("https://pointandeat.com/download");
    expect(firstNameOf("sam@example.com")).toBe("");
    expect(firstNameOf(null)).toBe("");
  });
});

const blocks: Block[] = blocksSchema.parse([
  { id: "h", type: "heading", text: "Hello {{first_name|there}}" },
  { id: "p", type: "paragraph", text: "Line one\nLine <two>" },
  { id: "b", type: "button", label: "Open", url: "{{app_url}}/log" },
  { id: "x", type: "button", label: "Bad", url: "javascript:alert(1)" },
  { id: "d", type: "divider" },
  { id: "s", type: "spacer", height: 20 },
]);

describe("render", () => {
  const values = { first_name: "Sam", app_url: "https://app.example.com" };
  it("marketing has unsubscribe + postal address", () => {
    const r = renderEmail({ subject: "Hi {{first_name}}", preheader: "pre", blocks, category: "marketing" }, values, {
      appUrl: "https://app.example.com",
      postalAddress: "1 Main St, Oxford, MS 38655",
      unsubscribeUrl: "https://app.example.com/unsubscribe?t=abc",
    });
    expect(r.subject).toBe("Hi Sam");
    expect(r.html).toContain("https://app.example.com/unsubscribe?t=abc");
    expect(r.html).toContain("Unsubscribe");
    expect(r.html).toContain("1 Main St, Oxford, MS 38655");
    expect(r.html).toContain("https://app.example.com/icons/icon-192.png");
    expect(r.html).toContain("#0066f5");
    expect(r.html).toContain('href="https://app.example.com/log"');
    expect(r.html).not.toContain("javascript:");
    expect(r.html).toContain("Line one<br>Line &lt;two&gt;");
    expect(r.text).toContain("Unsubscribe: https://app.example.com/unsubscribe?t=abc");
    expect(r.text).toContain("1 Main St");
    expect(r.text).toContain("Open: https://app.example.com/log");
  });

  it("transactional has neither", () => {
    const r = renderEmail({ subject: "Receipt", blocks, category: "transactional" }, values, { appUrl: "https://app.example.com", postalAddress: "1 Main St", unsubscribeUrl: "https://x/unsub" });
    expect(r.html).not.toMatch(/unsubscribe/i);
    expect(r.html).not.toContain("1 Main St");
    expect(r.text).not.toMatch(/unsubscribe/i);
  });

  it("keeps the address on one small last line, and out of previews", () => {
    const tpl = { subject: "x", blocks, category: "marketing" as const };
    const r = renderEmail(tpl, values, { appUrl: "https://a", postalAddress: "1 Main St\nOxford, MS 38655", unsubscribeUrl: "https://a/u" });
    expect(r.html).toMatch(/font-size:10px[^>]*>Point &amp; Eat, 1 Main St, Oxford, MS 38655<\/div><\/td>/);
    expect(r.html.match(/1 Main St/g)).toHaveLength(1);
    expect(r.html.indexOf("1 Main St")).toBeGreaterThan(r.html.indexOf("Unsubscribe"));
    expect(r.text.trimEnd().endsWith("Point & Eat, 1 Main St, Oxford, MS 38655")).toBe(true);
    const p = renderEmail(tpl, values, { appUrl: "https://a", postalAddress: "1 Main St", preview: true });
    expect(p.html + p.text).not.toContain("1 Main St");
    expect(p.html).toContain(POSTAL_PLACEHOLDER);
  });

  it("refuses marketing without an address unless previewing", () => {
    expect(() => renderEmail({ subject: "x", blocks, category: "marketing" }, values, { appUrl: "https://a", postalAddress: null })).toThrow(MissingPostalAddressError);
    const r = renderEmail({ subject: "x", blocks, category: "marketing" }, values, { appUrl: "https://a", postalAddress: "", preview: true });
    expect(r.html).toContain(POSTAL_PLACEHOLDER);
  });

  it("only allows safe link schemes", () => {
    expect(safeUrl("javascript:alert(1)", "https://a")).toBe("#");
    expect(safeUrl("/x", "https://a/")).toBe("https://a/x");
    expect(safeUrl("mailto:hi@x.com", "https://a")).toBe("mailto:hi@x.com");
    expect(safeUrl("https://pointandeat.com/download", "https://a")).toBe("https://pointandeat.com/download");
  });
});

describe("tokens", () => {
  const secret = "test-secret";
  it("round-trips and rejects tampering", () => {
    const t = signToken({ k: "u", u: U1, m: M1 }, secret);
    expect(verifyToken(t, secret)).toEqual({ k: "u", u: U1, m: M1 });
    expect(verifyToken(t, secret, "u")?.u).toBe(U1);
    expect(verifyToken(t, secret, "c")).toBeNull();
    expect(verifyToken(t, "other-secret")).toBeNull();
    const [body, sig] = t.split(".");
    const forged = Buffer.from(JSON.stringify({ k: "u", u: "33333333-3333-4333-8333-333333333333" })).toString("base64url");
    expect(verifyToken(`${forged}.${sig}`, secret)).toBeNull();
    expect(verifyToken(`${body}.${sig.slice(0, -2)}xx`, secret)).toBeNull();
    expect(verifyToken("garbage", secret)).toBeNull();
    expect(verifyToken("", secret)).toBeNull();
  });
  it("rejects payloads that aren't ours", () => {
    expect(verifyToken(signToken({ k: "u", u: "not-a-uuid" }, secret), secret)).toBeNull();
  });
});

describe("svix", () => {
  const secret = "whsec_" + Buffer.from("super-secret-key-bytes").toString("base64");
  const body = '{"type":"email.delivered","data":{"email_id":"abc"}}';
  const now = 1_800_000_000;
  it("accepts a valid signature (any of several)", () => {
    const sig = svixSign(secret, "msg_1", now, body);
    expect(verifySvix({ id: "msg_1", timestamp: String(now), signature: `v1,bogus v1,${sig}` }, body, secret, now)).toEqual({ ok: true });
  });
  it("rejects a bad signature, a changed body and missing headers", () => {
    const sig = svixSign(secret, "msg_1", now, body);
    expect(verifySvix({ id: "msg_1", timestamp: String(now), signature: `v1,${sig}` }, body + " ", secret, now).ok).toBe(false);
    expect(verifySvix({ id: "msg_2", timestamp: String(now), signature: `v1,${sig}` }, body, secret, now).ok).toBe(false);
    expect(verifySvix({ id: null, timestamp: String(now), signature: `v1,${sig}` }, body, secret, now)).toEqual({ ok: false, reason: "missing_headers" });
  });
  it("rejects old and future timestamps", () => {
    const old = now - 6 * 60;
    const sig = svixSign(secret, "msg_1", old, body);
    expect(verifySvix({ id: "msg_1", timestamp: String(old), signature: `v1,${sig}` }, body, secret, now)).toEqual({ ok: false, reason: "stale" });
    const future = now + 6 * 60;
    expect(verifySvix({ id: "msg_1", timestamp: String(future), signature: `v1,${svixSign(secret, "msg_1", future, body)}` }, body, secret, now).ok).toBe(false);
    const recent = now - 4 * 60;
    expect(verifySvix({ id: "msg_1", timestamp: String(recent), signature: `v1,${svixSign(secret, "msg_1", recent, body)}` }, body, secret, now).ok).toBe(true);
  });
});

describe("gate math", () => {
  const quiet = { startHour: 9, endHour: 20 };

  it("converts wall time across time zones and DST", () => {
    // 9:00 in Chicago on a winter day = 15:00 UTC; on a summer day = 14:00 UTC.
    expect(zonedToUtc(2026, 1, 15, 9, "America/Chicago").toISOString()).toBe("2026-01-15T15:00:00.000Z");
    expect(zonedToUtc(2026, 7, 15, 9, "America/Chicago").toISOString()).toBe("2026-07-15T14:00:00.000Z");
    expect(zonedToUtc(2026, 7, 15, 9, "Asia/Tokyo").toISOString()).toBe("2026-07-15T00:00:00.000Z");
    expect(wallTime(new Date("2026-12-14T02:30:00Z"), "America/New_York").hour).toBe(21);
  });

  it("allows sends inside quiet-hours window", () => {
    const now = new Date("2026-12-14T18:00:00Z"); // 12:00 in Chicago
    expect(decideGate({ now, sentInWindow: 0, oldestInWindow: null, cap: 3, timezone: "America/Chicago", quietHours: quiet })).toEqual({ allowed: true });
  });

  it("defers to the next local 9:00 during quiet hours", () => {
    // 21:30 in Chicago (03:30 UTC next day) → 9:00 Chicago next morning = 15:00 UTC.
    const late = new Date("2026-12-15T03:30:00Z");
    const g = decideGate({ now: late, sentInWindow: 0, oldestInWindow: null, cap: 3, timezone: "America/Chicago", quietHours: quiet });
    expect(g).toEqual({ allowed: false, reason: "quiet_hours", retryAt: new Date("2026-12-15T15:00:00Z") });
    // 06:00 in Tokyo → 09:00 the same Tokyo day.
    const early = new Date("2026-12-14T21:00:00Z");
    expect(nextAllowedTime(early, "Asia/Tokyo", 9, 20).toISOString()).toBe("2026-12-15T00:00:00.000Z");
    // Same instant is fine in London (21:00 → quiet), and in LA (13:00 → allowed).
    expect(nextAllowedTime(early, "America/Los_Angeles", 9, 20).getTime()).toBe(early.getTime());
    expect(nextAllowedTime(early, "Europe/London", 9, 20).toISOString()).toBe("2026-12-15T09:00:00.000Z");
  });

  it("caps on the rolling 7 days and retries when the oldest message ages out", () => {
    const now = new Date("2026-12-14T18:00:00Z");
    const oldest = new Date("2026-12-10T16:00:00Z"); // ages out 2026-12-17T16:00:01Z = 10:00 Chicago (allowed)
    const g = decideGate({ now, sentInWindow: 3, oldestInWindow: oldest, cap: 3, timezone: "America/Chicago", quietHours: quiet });
    expect(g.allowed).toBe(false);
    if (!g.allowed) {
      expect(g.reason).toBe("capped");
      expect(g.retryAt.toISOString()).toBe("2026-12-17T16:00:01.000Z");
    }
    // Ages out at night in Chicago → pushed to the next morning.
    const g2 = decideGate({ now, sentInWindow: 1, oldestInWindow: new Date("2026-12-11T04:00:00Z"), cap: 1, timezone: "America/Chicago", quietHours: quiet });
    if (g2.allowed) throw new Error("expected capped");
    expect(g2.retryAt.toISOString()).toBe("2026-12-18T15:00:00.000Z");
    // A cap of 0 blocks everything.
    expect(decideGate({ now, sentInWindow: 0, oldestInWindow: null, cap: 0, timezone: "UTC", quietHours: quiet }).allowed).toBe(false);
  });

  it("handles overnight windows and bad time zones", () => {
    expect(inAllowedWindow(23, 22, 6)).toBe(true);
    expect(inAllowedWindow(12, 22, 6)).toBe(false);
    const now = new Date("2026-12-14T18:00:00Z");
    expect(decideGate({ now, sentInWindow: 0, oldestInWindow: null, cap: 3, timezone: "Not/AZone", quietHours: quiet })).toEqual({ allowed: true });
  });
});

describe("broadcast exclusions", () => {
  const base: RecipientFlags = { disabled: false, hasEmail: true, suppressed: false, optIn: true, pushEnabled: true, recentMarketing: 0 };
  const email = { channel: "email" as const, category: "marketing" as const, applyCaps: true, cap: 3 };
  it("classifies with the same precedence as the SQL estimate", () => {
    expect(exclusionFor(base, email)).toBeNull();
    expect(exclusionFor({ ...base, disabled: true, suppressed: true }, email)).toBe("disabled");
    expect(exclusionFor({ ...base, suppressed: true, optIn: false }, email)).toBe("suppressed");
    expect(exclusionFor({ ...base, optIn: false }, email)).toBe("unsubscribed");
    expect(exclusionFor({ ...base, optIn: false }, { ...email, category: "transactional" })).toBeNull();
    expect(exclusionFor({ ...base, recentMarketing: 3 }, email)).toBe("capped");
    expect(exclusionFor({ ...base, recentMarketing: 3 }, { ...email, applyCaps: false })).toBeNull();
    expect(exclusionFor({ ...base, pushEnabled: false }, { ...email, channel: "push", cap: 1 })).toBe("no_push");
    expect(exclusionFor({ ...base, optIn: false }, { ...email, channel: "push", cap: 1 })).toBeNull();
  });
  it("counts and normalises estimates", () => {
    const est = countExclusions([base, { ...base, optIn: false }, { ...base, suppressed: true }, { ...base, recentMarketing: 5 }, { ...base, hasEmail: false }], email);
    expect(est).toEqual({ segmentTotal: 5, recipients: 1, excludedTotal: 4, excluded: { disabled: 0, suppressed: 1, unsubscribed: 1, no_email: 1, no_push: 0, capped: 1 } });
    const fromSql = estimateFromRow({ segment_total: "10", recipients: "7", suppressed: 2, capped: "1" });
    expect(fromSql.recipients).toBe(7);
    expect(fromSql.excludedTotal).toBe(3);
    expect(fromSql.excluded.unsubscribed).toBe(0);
    expect(estimateFromRow(null).segmentTotal).toBe(0);
  });
});

describe("resend helpers", () => {
  it("sanitises tags and extracts addresses", () => {
    expect(tagValue("a b/c")).toBe("a_b_c");
    expect(addressOf("Point & Eat <hi@pointandeat.com>")).toBe("hi@pointandeat.com");
    expect(addressOf("hi@pointandeat.com")).toBe("hi@pointandeat.com");
    expect(addressOf("nope")).toBeNull();
  });
});
