import { describe, expect, it } from "vitest";
import {
  ATTRIBUTION_COOKIE,
  attributionCookieString,
  blogSlugFromPath,
  captureAttribution,
  isInternalHost,
  parseAttributionCookie,
  sanitizeAttribution,
  serializeAttribution,
} from "@/lib/attribution";
import { buildCohorts, buildFunnel, cac, channelKey, costPerSignup, dayRetention, fmtDuration, grossMargin, heatAlpha, kpi, paybackMonths, type FunnelStepRaw } from "@/lib/ops/metrics/math";

describe("attribution capture", () => {
  const now = new Date("2026-12-01T10:00:00Z");

  it("captures UTM tags, landing path and blog slug; drops the query from the path", () => {
    const a = captureAttribution("https://pointandeat.com/blog/high-protein-snacks?utm_source=TikTok&utm_medium=paid&utm_campaign=dec", "", now);
    expect(a.utm_source).toBe("TikTok");
    expect(a.utm_medium).toBe("paid");
    expect(a.utm_campaign).toBe("dec");
    expect(a.landing_path).toBe("/blog/high-protein-snacks");
    expect(a.blog_slug).toBe("high-protein-snacks");
    expect(a.referrer).toBeNull();
    expect(a.first_seen_at).toBe(now.toISOString());
  });

  it("keeps external referrers without their query string and ignores our own hosts", () => {
    const ext = captureAttribution("https://pointandeat.com/", "https://www.google.com/search?q=calorie+app", now);
    expect(ext.referrer).toBe("https://www.google.com/search");
    expect(ext.referrer_host).toBe("google.com");
    expect(captureAttribution("https://pointandeat.com/pricing", "https://pointandeat.com/", now).referrer).toBeNull();
    expect(captureAttribution("https://pointandeat.com/", "https://app.pointandeat.com/login", now).referrer).toBeNull();
    expect(isInternalHost("www.pointandeat.com", "pointandeat.com")).toBe(true);
    expect(isInternalHost("notpointandeat.com", "pointandeat.com")).toBe(false);
  });

  it("only treats /blog/<slug> as a blog post", () => {
    expect(blogSlugFromPath("/blog/abc-1")).toBe("abc-1");
    expect(blogSlugFromPath("/blog")).toBeNull();
    expect(blogSlugFromPath("/blog/a/b")).toBeNull();
    expect(blogSlugFromPath("/pricing")).toBeNull();
  });

  it("round-trips through the cookie and rejects junk", () => {
    const a = captureAttribution("https://pointandeat.com/?utm_source=reddit", "https://old.reddit.com/r/loseit/", now);
    const back = parseAttributionCookie(serializeAttribution(a));
    expect(back).toEqual(a);
    expect(parseAttributionCookie(undefined)).toBeNull();
    expect(parseAttributionCookie("not json")).toBeNull();
    expect(parseAttributionCookie(encodeURIComponent("[1,2]"))).toBeNull();
    expect(parseAttributionCookie("%E0%A4%A")).toBeNull();
    expect(parseAttributionCookie("x".repeat(5000))).toBeNull();
  });

  it("sanitises to column limits and strips control characters and bad values", () => {
    const a = sanitizeAttribution({
      utm_source: `  ${"s".repeat(500)}  `,
      utm_medium: "cpc\u0000\u001f",
      utm_term: 42,
      landing_path: "javascript:alert(1)",
      referrer: "ftp://x",
      blog_slug: "../etc",
      first_seen_at: "yesterday-ish",
      referrer_host: "WWW.Example.COM",
    });
    expect(a.utm_source).toHaveLength(100);
    expect(a.utm_medium).toBe("cpc");
    expect(a.utm_term).toBeNull();
    expect(a.landing_path).toBeNull();
    expect(a.referrer).toBeNull();
    expect(a.blog_slug).toBeNull();
    expect(a.first_seen_at).toBeNull();
    expect(a.referrer_host).toBe("www.example.com");
  });

  it("scopes the cookie to .pointandeat.com only on our domain", () => {
    const a = captureAttribution("https://pointandeat.com/", "", now);
    const prod = attributionCookieString(a, "pointandeat.com", true);
    expect(prod.startsWith(`${ATTRIBUTION_COOKIE}=`)).toBe(true);
    expect(prod).toContain("Domain=.pointandeat.com");
    expect(prod).toContain(`Max-Age=${90 * 86400}`);
    expect(prod).toContain("SameSite=Lax");
    expect(prod).toContain("Secure");
    const local = attributionCookieString(a, "localhost", false);
    expect(local).not.toContain("Domain=");
    expect(local).not.toContain("Secure");
    // Worst case stays well under the 4 KB cookie limit.
    const big = sanitizeAttribution(Object.fromEntries(["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "referrer", "referrer_host", "landing_path"].map((k) => [k, k === "referrer" ? `https://x.com/${"é".repeat(400)}` : k === "landing_path" ? `/${"é".repeat(400)}` : "é".repeat(400)])));
    expect(attributionCookieString(big, "pointandeat.com", true).length).toBeLessThan(4000);
  });
});

describe("funnel math", () => {
  const raw: FunnelStepRaw[] = [
    { key: "install", reached: 0, in_order: 0, median_seconds: null },
    { key: "signed_up", reached: 100, in_order: 100, median_seconds: null },
    { key: "onboarding_completed", reached: 80, in_order: 80, median_seconds: 120 },
    { key: "first_scan", reached: 70, in_order: 60, median_seconds: 3600 },
    { key: "fifth_scan", reached: 30, in_order: 25, median_seconds: 86400 },
    { key: "paywall_viewed", reached: 20, in_order: 10, median_seconds: null },
    { key: "trial_limit_reached", reached: 10, in_order: 5, median_seconds: null },
    { key: "paid", reached: 8, in_order: 2, median_seconds: 7200 },
  ];

  it("computes step and overall rates, hiding install when it isn't tracked", () => {
    const steps = buildFunnel(raw, { inOrder: false, includeInstall: false });
    expect(steps.map((s) => s.key)[0]).toBe("signed_up");
    expect(steps[0].stepRate).toBeNull();
    expect(steps[0].overallRate).toBe(1);
    expect(steps[1].stepRate).toBeCloseTo(0.8);
    expect(steps[2].stepRate).toBeCloseTo(70 / 80);
    expect(steps.at(-1)!.overallRate).toBeCloseTo(0.08);
    expect(steps[0].medianSeconds).toBeNull();
    expect(steps[2].medianSeconds).toBe(3600);
  });

  it("uses strict counts in order mode and survives zero steps", () => {
    const steps = buildFunnel(raw, { inOrder: true, includeInstall: true });
    expect(steps[0].key).toBe("install");
    expect(steps[1].stepRate).toBeNull(); // 100 / 0 installs
    expect(steps.find((s) => s.key === "paid")!.count).toBe(2);
    expect(buildFunnel([], { inOrder: true, includeInstall: false }).every((s) => s.count === 0 && s.overallRate === null)).toBe(true);
  });

  it("formats durations", () => {
    expect(fmtDuration(null)).toBe("—");
    expect(fmtDuration(45)).toBe("45 s");
    expect(fmtDuration(90)).toBe("1.5 min");
    expect(fmtDuration(7200)).toBe("2 h");
    expect(fmtDuration(3 * 86400)).toBe("3 days");
    expect(fmtDuration(-5)).toBe("—");
  });
});

describe("retention formatting", () => {
  it("groups cohort cells newest first with rates and gaps", () => {
    const rows = buildCohorts([
      { cohort_week: "2026-11-02", cohort_size: 10, week_offset: 0, active_users: 10, available: true, complete: true },
      { cohort_week: "2026-11-02", cohort_size: 10, week_offset: 1, active_users: 4, available: true, complete: true },
      { cohort_week: "2026-11-02", cohort_size: 10, week_offset: 2, active_users: 0, available: false, complete: false },
      { cohort_week: "2026-11-09", cohort_size: 5, week_offset: 0, active_users: 2, available: true, complete: false },
    ]);
    expect(rows.map((r) => r.week)).toEqual(["2026-11-09", "2026-11-02"]);
    expect(rows[1].cells[1]).toEqual({ rate: 0.4, active: 4, complete: true });
    expect(rows[1].cells[2]).toBeNull();
    expect(rows[0].cells[0]?.complete).toBe(false);
    expect(rows[0].cells).toHaveLength(13);
  });

  it("maps rates to heatmap opacity and computes day-N retention", () => {
    expect(heatAlpha(null)).toBe(0);
    expect(heatAlpha(0)).toBeCloseTo(0.06);
    expect(heatAlpha(1)).toBeCloseTo(0.9);
    expect(heatAlpha(2)).toBeCloseTo(0.9);
    expect(heatAlpha(0.25)).toBeGreaterThan(heatAlpha(0.1));
    expect(dayRetention({ eligible: 20, retained: 5 })).toBe(0.25);
    expect(dayRetention({ eligible: 0, retained: 0 })).toBeNull();
    expect(dayRetention(undefined)).toBeNull();
  });
});

describe("KPI, CAC and payback math", () => {
  it("computes period-over-period change", () => {
    expect(kpi(120, 100).change).toBeCloseTo(0.2);
    expect(kpi(5, 0).change).toBeNull();
    expect(kpi(5, null)).toEqual({ current: 5, previous: null, change: null });
    expect(kpi(-50, -100).change).toBeCloseTo(0.5);
  });

  it("computes gross margin only with revenue", () => {
    expect(grossMargin(100, 20)).toBeCloseTo(0.8);
    expect(grossMargin(0, 5)).toBeNull();
    expect(grossMargin(10, 20)).toBeCloseTo(-1);
  });

  it("computes CAC, cost per sign-up and payback", () => {
    expect(cac(300, 3)).toBe(100);
    expect(cac(300, 0)).toBeNull();
    expect(cac(0, 3)).toBeNull();
    expect(costPerSignup(300, 60)).toBe(5);
    expect(paybackMonths(100, 8.49)).toBeCloseTo(11.78, 2);
    expect(paybackMonths(null, 8.49)).toBeNull();
    expect(paybackMonths(100, 0)).toBeNull();
    expect(channelKey("  TikTok ")).toBe("tiktok");
  });
});
