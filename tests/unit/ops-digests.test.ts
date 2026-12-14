import { describe, expect, it } from "vitest";
import {
  ALERT_COOLDOWN_MS,
  evaluateAiBudget,
  evaluateErrorSpike,
  evaluateNewPaid,
  evaluateRefundSpike,
  evaluateWebhookFailures,
  isCoolingDown,
  latestEventAt,
  markAlertSent,
  NEW_PAID_CURSOR,
  newPaidCursor,
} from "@/lib/ops/digests/alerts";
import { buildDigestContent, escapeHtml, renderAlert, renderDigest } from "@/lib/ops/digests/content";
import { listReportMonths, monthsAgo, parseReportMonth } from "@/lib/ops/digests/report-month";
import { buildHighlights, buildReportKpis, fmtKpiChange, reportCsv, type MonthlyReport } from "@/lib/ops/digests/report-shape";
import { digestPeriod, isDigestDue, localParts, safeTimeZone, zonedToUtc, type DigestSchedule } from "@/lib/ops/digests/schedule";
import { kpi } from "@/lib/ops/metrics/math";

const at = (iso: string) => new Date(iso);
const daily = (h = 8): DigestSchedule => ({ digest_frequency: "daily", send_hour: h, weekly_day: 1 });
const weekly = (day: number, h = 8): DigestSchedule => ({ digest_frequency: "weekly", send_hour: h, weekly_day: day });
const monthly = (h = 8): DigestSchedule => ({ digest_frequency: "monthly", send_hour: h, weekly_day: 1 });

describe("isDigestDue", () => {
  it("never sends when off", () => {
    expect(isDigestDue({ digest_frequency: "off", send_hour: 0, weekly_day: 0 }, at("2026-12-14T15:00:00Z"), "UTC", null)).toBe(false);
  });

  it("daily: due from the local send hour (America/Chicago, CST = UTC−6)", () => {
    expect(isDigestDue(daily(), at("2026-12-14T13:59:00Z"), "America/Chicago", null)).toBe(false); // 07:59
    expect(isDigestDue(daily(), at("2026-12-14T14:00:00Z"), "America/Chicago", null)).toBe(true); // 08:00
  });

  it("daily: no double send the same local day, sends again the next day", () => {
    const sent = "2026-12-14T14:05:00Z";
    expect(isDigestDue(daily(), at("2026-12-14T15:00:00Z"), "America/Chicago", sent)).toBe(false);
    expect(isDigestDue(daily(), at("2026-12-15T05:30:00Z"), "America/Chicago", sent)).toBe(false); // 23:30 local, same day
    expect(isDigestDue(daily(), at("2026-12-15T14:00:00Z"), "America/Chicago", sent)).toBe(true);
  });

  it("missed hour is caught up later the same day, but not the next day before the hour", () => {
    const yesterday = "2026-12-13T14:00:00Z";
    expect(isDigestDue(daily(), at("2026-12-14T20:00:00Z"), "America/Chicago", yesterday)).toBe(true); // 14:00 local
    expect(isDigestDue(daily(), at("2026-12-16T13:00:00Z"), "America/Chicago", yesterday)).toBe(false); // 07:00, skipped day isn't resent early
  });

  it("weekly: only on the chosen weekday (local)", () => {
    // 2026-12-14 is a Monday. In Chicago at 01:00Z Monday it's still Sunday evening.
    expect(isDigestDue(weekly(1), at("2026-12-14T14:00:00Z"), "America/Chicago", null)).toBe(true);
    expect(isDigestDue(weekly(1, 0), at("2026-12-14T01:00:00Z"), "America/Chicago", null)).toBe(false);
    expect(isDigestDue(weekly(2), at("2026-12-14T14:00:00Z"), "America/Chicago", null)).toBe(false);
  });

  it("weekly: never twice within 7 days, even after changing the weekday", () => {
    expect(isDigestDue(weekly(1), at("2026-12-21T14:00:00Z"), "America/Chicago", "2026-12-14T14:00:00Z")).toBe(true);
    // Sent Monday, then switched to Wednesday: Wednesday the same week is skipped.
    expect(isDigestDue(weekly(3), at("2026-12-16T14:00:00Z"), "America/Chicago", "2026-12-14T14:00:00Z")).toBe(false);
  });

  it("monthly: on the 1st only, once", () => {
    expect(isDigestDue(monthly(), at("2026-12-01T08:00:00Z"), "Europe/London", null)).toBe(true);
    expect(isDigestDue(monthly(), at("2026-12-01T07:59:00Z"), "Europe/London", null)).toBe(false);
    expect(isDigestDue(monthly(), at("2026-12-02T08:00:00Z"), "Europe/London", null)).toBe(false);
    expect(isDigestDue(monthly(), at("2026-12-01T09:00:00Z"), "Europe/London", "2026-12-01T08:00:00Z")).toBe(false);
    expect(isDigestDue(monthly(), at("2026-12-01T09:00:00Z"), "Europe/London", "2026-11-01T08:00:00Z")).toBe(true);
  });

  it("Europe/London spring forward: the skipped 01:00 hour sends at 02:00 BST", () => {
    // 2026-03-29 01:00 UTC clocks jump from 01:00 GMT to 02:00 BST.
    expect(isDigestDue(daily(1), at("2026-03-29T00:30:00Z"), "Europe/London", null)).toBe(false);
    expect(isDigestDue(daily(1), at("2026-03-29T01:00:00Z"), "Europe/London", null)).toBe(true);
  });

  it("Europe/London fall back: the repeated 01:00 hour doesn't double send", () => {
    // 2026-10-25: 00:00Z = 01:00 BST, 01:00Z = 01:00 GMT again.
    expect(isDigestDue(daily(1), at("2026-10-25T00:00:00Z"), "Europe/London", null)).toBe(true);
    expect(isDigestDue(daily(1), at("2026-10-25T01:00:00Z"), "Europe/London", "2026-10-25T00:00:00Z")).toBe(false);
  });

  it("America/Chicago after DST starts uses CDT (UTC−5)", () => {
    expect(isDigestDue(daily(), at("2026-03-08T12:59:00Z"), "America/Chicago", null)).toBe(false);
    expect(isDigestDue(daily(), at("2026-03-08T13:00:00Z"), "America/Chicago", null)).toBe(true);
  });

  it("invalid time zones fall back to UTC; future last_digest_at blocks", () => {
    expect(safeTimeZone("Not/AZone")).toBe("UTC");
    expect(isDigestDue(daily(), at("2026-12-14T08:00:00Z"), "Not/AZone", null)).toBe(true);
    expect(isDigestDue(daily(), at("2026-12-14T08:00:00Z"), "UTC", "2026-12-20T00:00:00Z")).toBe(false);
  });
});

describe("time zone helpers", () => {
  it("localParts reads wall-clock time and weekday", () => {
    expect(localParts(at("2026-12-14T02:30:00Z"), "America/Chicago")).toMatchObject({ year: 2026, month: 12, day: 13, hour: 20, minute: 30, weekday: 0 });
  });
  it("zonedToUtc handles offsets and DST gaps", () => {
    expect(zonedToUtc(2026, 12, 1, 0, "America/Chicago").toISOString()).toBe("2026-12-01T06:00:00.000Z");
    expect(zonedToUtc(2026, 7, 1, 0, "Europe/London").toISOString()).toBe("2026-06-30T23:00:00.000Z");
    expect(zonedToUtc(2026, 3, 29, 1, "Europe/London").toISOString()).toBe("2026-03-29T01:00:00.000Z"); // 01:00 doesn't exist → 02:00 BST
    expect(zonedToUtc(2026, 1, 0, 0, "UTC").toISOString()).toBe("2025-12-31T00:00:00.000Z");
  });
});

describe("digestPeriod", () => {
  it("monthly = previous calendar month in the person's zone", () => {
    const p = digestPeriod("monthly", at("2026-12-01T08:00:00Z"), "Europe/London");
    expect(p.start).toBe("2026-11-01T00:00:00.000Z");
    expect(p.end).toBe("2026-12-01T00:00:00.000Z");
    expect(p.prevStart).toBe("2026-09-30T23:00:00.000Z"); // 1 Oct 00:00 BST
    expect(p.prevEnd).toBe(p.start);
    expect(p.month).toBe("2026-11");
    expect(p.label).toBe("November 2026");
    expect(p.days).toBe(30);
  });
  it("monthly in January covers December of the previous year", () => {
    const p = digestPeriod("monthly", at("2027-01-01T14:00:00Z"), "America/Chicago");
    expect(p.month).toBe("2026-12");
    expect(p.start).toBe("2026-12-01T06:00:00.000Z");
    expect(p.end).toBe("2027-01-01T06:00:00.000Z");
  });
  it("daily = previous local day (23 h across spring forward)", () => {
    const p = digestPeriod("daily", at("2026-03-09T13:00:00Z"), "America/Chicago");
    expect(p.start).toBe("2026-03-08T06:00:00.000Z");
    expect(p.end).toBe("2026-03-09T05:00:00.000Z");
    expect(p.prevStart).toBe("2026-03-07T06:00:00.000Z");
  });
  it("weekly = previous 7 local days", () => {
    const p = digestPeriod("weekly", at("2026-12-14T14:00:00Z"), "America/Chicago");
    expect(p.start).toBe("2026-12-07T06:00:00.000Z");
    expect(p.end).toBe("2026-12-14T06:00:00.000Z");
    expect(p.prevStart).toBe("2026-11-30T06:00:00.000Z");
    expect(p.label).toBe("Dec 7 – Dec 13");
    expect(p.key).toContain("weekly:");
  });
});

describe("alerts", () => {
  const now = at("2026-12-14T12:00:00Z");

  it("24 h cooldown per alert", () => {
    expect(isCoolingDown({}, "ai_budget", now)).toBe(false);
    const last = markAlertSent({}, "ai_budget", now);
    expect(isCoolingDown(last, "ai_budget", new Date(now.getTime() + ALERT_COOLDOWN_MS - 1))).toBe(true);
    expect(isCoolingDown(last, "ai_budget", new Date(now.getTime() + ALERT_COOLDOWN_MS))).toBe(false);
    expect(isCoolingDown(last, "error_spike", now)).toBe(false);
    expect(isCoolingDown({ ai_budget: "garbage" }, "ai_budget", now)).toBe(false);
  });

  it("ai_budget triggers at the threshold % of the budget", () => {
    expect(evaluateAiBudget({ monthToDateUsd: 79.9, budgetUsd: 100, thresholdPct: 80 })).toBeNull();
    const a = evaluateAiBudget({ monthToDateUsd: 80, budgetUsd: 100, thresholdPct: 80 });
    expect(a?.key).toBe("ai_budget");
    expect(a?.title).toContain("80%");
    expect(evaluateAiBudget({ monthToDateUsd: 500, budgetUsd: 0, thresholdPct: 80 })).toBeNull();
  });

  it("error_spike and refund_spike compare to thresholds", () => {
    expect(evaluateErrorSpike({ errorsLastHour: 19, threshold: 20 })).toBeNull();
    expect(evaluateErrorSpike({ errorsLastHour: 20, threshold: 20, topCategories: [{ category: "ai", count: 15 }] })?.body).toContain("ai (15)");
    expect(evaluateRefundSpike({ refundsLast24h: 2, refundedUsd: 20, threshold: 3 })).toBeNull();
    expect(evaluateRefundSpike({ refundsLast24h: 3, refundedUsd: -29.97, threshold: 3 })?.body).toContain("$29.97");
  });

  it("webhook_failures: RevenueCat event errors or a recent run error", () => {
    expect(evaluateWebhookFailures({ revenuecatEventErrors24h: 0, now })).toBeNull();
    expect(evaluateWebhookFailures({ revenuecatEventErrors24h: 0, resendRun: { last_error: "bad sig", last_error_at: "2026-12-12T00:00:00Z" }, now })).toBeNull();
    const a = evaluateWebhookFailures({ revenuecatEventErrors24h: 0, resendRun: { last_error: "bad sig", last_error_at: "2026-12-14T11:00:00Z" }, now });
    expect(a?.title).toBe("Resend webhook failures");
    const b = evaluateWebhookFailures({ revenuecatEventErrors24h: 2, resendRun: { last_error: "x", last_error_at: "2026-12-14T11:00:00Z" }, now });
    expect(b?.title).toBe("RevenueCat and Resend webhook failures");
    expect(b?.path).toBe("/billing");
  });

  it("new_paid: one alert listing events after the cursor; cursor advances", () => {
    const events = [
      { userId: "u1", email: "a@x.com", occurredAt: "2026-12-14T10:00:00+00:00", priceUsd: 9.99 },
      { userId: "u2", email: "b@x.com", occurredAt: "2026-12-14T11:00:00Z", priceUsd: 59.99 },
      { userId: "u0", email: "old@x.com", occurredAt: "2026-12-13T09:00:00Z", priceUsd: 9.99 },
    ];
    const cursor = "2026-12-14T00:00:00.000Z";
    const a = evaluateNewPaid({ events, cursor });
    expect(a?.title).toBe("2 new paying subscribers");
    expect(a?.lines).toHaveLength(2);
    expect(a?.body).not.toContain("old@x.com");
    expect(latestEventAt(events, cursor)).toBe("2026-12-14T11:00:00.000Z");
    expect(evaluateNewPaid({ events, cursor: "2026-12-14T11:00:00.000Z" })).toBeNull();
    const one = evaluateNewPaid({ events: [events[0]], cursor });
    expect(one?.path).toBe("/users/u1");
  });

  it("new_paid cursor defaults to 24 h back", () => {
    expect(newPaidCursor({}, now)).toBe("2026-12-13T12:00:00.000Z");
    expect(newPaidCursor({ [NEW_PAID_CURSOR]: "2026-12-14T01:00:00.000Z" }, now)).toBe("2026-12-14T01:00:00.000Z");
  });

  it("renders alerts with escaped HTML", () => {
    const m = renderAlert({ key: "error_spike", title: "<b>x</b>", body: "a & b", path: "/settings/integrations", lines: [] }, "https://admin.example.com");
    expect(m.html).toContain("&lt;b&gt;x&lt;/b&gt;");
    expect(m.html).not.toContain("<b>x</b>");
    expect(m.push.url).toBe("https://admin.example.com/settings/integrations");
    expect(m.subject).toBe("[Alert] <b>x</b>");
  });
});

// ---------------------------------------------------------------- digest content

function kpis() {
  return {
    newSignups: kpi(120, 100),
    activeTrials: kpi(40),
    paidConversions: kpi(12, 8),
    trialToPaid: kpi(0.1, 0.08),
    payingSubscribers: kpi(50, 45),
    mrrUsd: kpi(500, 450),
    netRevenueUsd: kpi(420, 400),
    grossRevenueUsd: kpi(500, 470),
    churnedSubscribers: kpi(2, 3),
    churnRate: kpi(0.04, 0.066),
    aiSpendUsd: kpi(80, 60),
    grossMargin: kpi(0.81, 0.85),
    scans: kpi(3000, 2500),
    mau: kpi(300, 280),
    emailsSent: kpi(200, 0),
    emailOpenRate: kpi(0.42, null),
    topSources: [{ source: "tiktok", signups: 60, paid: 5 }],
  };
}

describe("digest content", () => {
  it("monthly digest links every number into the dashboard and to the monthly report", () => {
    const period = digestPeriod("monthly", at("2026-12-01T08:00:00Z"), "UTC");
    const c = buildDigestContent(period, kpis(), null);
    expect(c.ctaPath).toBe("/reports/2026-11");
    expect(c.metrics.map((m) => m.label)).toEqual(
      expect.arrayContaining(["New sign-ups", "Active trials (now)", "Trial → paid conversions", "MRR", "Net revenue", "Churn", "AI spend", "Gross margin", "Emails sent · open rate"]),
    );
    expect(c.metrics.find((m) => m.label === "New sign-ups")?.change).toBe("+20% vs previous");
    expect(c.metrics.find((m) => m.label === "AI spend")?.good).toBe(false);
    const out = renderDigest(c, "https://admin.example.com", "Jordan Smith");
    expect(out.html).toContain('href="https://admin.example.com/funnel"');
    expect(out.html).toContain("https://admin.example.com/reports/2026-11");
    expect(out.html).toContain("Hi Jordan,");
    expect(out.text).toContain("tiktok: 60 sign-ups, 5 paid");
    expect(out.push.url).toBe("https://admin.example.com/reports/2026-11");
  });

  it("daily digest links to the overview", () => {
    const c = buildDigestContent(digestPeriod("daily", at("2026-12-14T08:00:00Z"), "UTC"), kpis(), null);
    expect(c.ctaPath).toBe("/");
    expect(c.subject).toContain("daily digest");
  });

  it("escapeHtml", () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
  });
});

// ---------------------------------------------------------------- reports

describe("report months", () => {
  const now = at("2026-12-14T12:00:00Z");

  it("parses and validates YYYY-MM", () => {
    for (const bad of ["", "2026-13", "2026-00", "2026-1", "26-11", "2026-11-01", "2027-01", "2019-12", "abcd-ef", "2026-11 "]) {
      expect(parseReportMonth(bad === "2026-11 " ? "2026-11x" : bad, now)).toBeNull();
    }
    const m = parseReportMonth("2026-11", now)!;
    expect(m.start).toBe("2026-11-01T00:00:00.000Z");
    expect(m.end).toBe("2026-12-01T00:00:00.000Z");
    expect(m.prevStart).toBe("2026-10-01T00:00:00.000Z");
    expect(m.prevEnd).toBe("2026-11-01T00:00:00.000Z");
    expect(m.prevKey).toBe("2026-10");
    expect(m.title).toBe("November 2026");
    expect(m.isCurrent).toBe(false);
    expect(m.days).toBe(30);
  });

  it("January compares with December of the previous year", () => {
    const m = parseReportMonth("2026-01", now)!;
    expect(m.prevStart).toBe("2025-12-01T00:00:00.000Z");
    expect(m.prevKey).toBe("2025-12");
  });

  it("current month runs to now and compares with the same elapsed time last month", () => {
    const m = parseReportMonth("2026-12", now)!;
    expect(m.isCurrent).toBe(true);
    expect(m.end).toBe(now.toISOString());
    expect(m.prevStart).toBe("2026-11-01T00:00:00.000Z");
    expect(m.prevEnd).toBe("2026-11-14T12:00:00.000Z");
    expect(m.label).toBe("December 2026 (so far)");
  });

  it("lists months from the first account to last month plus this month", () => {
    const list = listReportMonths("2026-09-20T10:00:00Z", now);
    expect(list.map((x) => x.key)).toEqual(["2026-12", "2026-11", "2026-10", "2026-09"]);
    expect(list[0].isCurrent).toBe(true);
    expect(listReportMonths(null, now).map((x) => x.key)).toEqual(["2026-12"]);
    expect(listReportMonths("2026-12-01T00:00:00Z", now)).toHaveLength(1);
    expect(listReportMonths("2010-01-01T00:00:00Z", now, 5)).toHaveLength(5);
  });

  it("monthsAgo", () => {
    expect(monthsAgo("2026-12", now)).toBe(0);
    expect(monthsAgo("2025-12", now)).toBe(12);
  });
});

describe("report KPIs, highlights and CSV", () => {
  it("builds KPI rows with relative change (points for percentages)", () => {
    const rows = buildReportKpis(kpis(), null);
    const signups = rows.find((r) => r.key === "signups")!;
    expect(signups.change).toBeCloseTo(0.2);
    const t2p = rows.find((r) => r.key === "trial_to_paid")!;
    expect(t2p.change).toBeCloseTo(0.02);
    expect(fmtKpiChange(t2p)).toBe("+2 pts");
    expect(fmtKpiChange(signups)).toBe("+20%");
    expect(rows.find((r) => r.key === "emails_sent")!.change).toBeNull(); // previous 0
  });

  it("highlights the biggest material movers and the top channel", () => {
    const rows = buildReportKpis(kpis(), null);
    const h = buildHighlights(rows, [{ source: "tiktok", signups: 60, paid: 5 }]);
    expect(h).toHaveLength(4);
    expect(h[0]).toMatch(/rose|fell/);
    expect(h[h.length - 1]).toContain("tiktok");
    // Tiny numbers aren't highlighted.
    const tiny = buildReportKpis({ ...kpis(), newSignups: kpi(2, 1), paidConversions: kpi(0, 0) }, null).filter((r) => r.key === "signups");
    expect(buildHighlights(tiny, [])[0]).toContain("No month-over-month comparison");
    expect(buildHighlights(rows, [], { isCurrent: true }).at(-1)).toContain("isn't over yet");
  });

  it("CSV stacks one table per section with header rows", () => {
    const report: MonthlyReport = {
      month: { key: "2026-11", title: "November 2026", label: "November 2026", start: "2026-11-01T00:00:00.000Z", end: "2026-12-01T00:00:00.000Z", prevStart: "2026-10-01T00:00:00.000Z", prevEnd: "2026-11-01T00:00:00.000Z", prevKey: "2026-10", isCurrent: false },
      generatedAt: "2026-12-14T12:00:00.000Z",
      revenueConfigured: false,
      revenueHasData: false,
      kpis: buildReportKpis(kpis(), null),
      highlights: ["Hello"],
      daily: [{ day: "2026-11-01", signups: 3, conversions: 1, scans: 10, aiSpendUsd: 0.5 }],
      mrrMovements: [],
      funnel: { cohort: 0, steps: [] },
      retention: { signups: 0, days: [], cohorts: [] },
      unitEconomics: { aiCostUsd: 1, scans: 2, activeUsers: 3, payingUsers: 0, netRevenueUsd: 0, costPerActiveUser: null, costPerScan: 0.5, revenuePerActiveUser: null, revenuePerPayingUser: null, grossMargin: null, marginPerActiveUser: null, byFeature: [], unprofitableUsers: 0 },
      revenue: null,
      channels: [],
    };
    const { headers, rows } = reportCsv(report);
    expect(headers[1]).toBe("November 2026");
    const sections = rows.filter((r) => typeof r[0] === "string" && (r[0] as string).startsWith("# ")).map((r) => r[0]);
    expect(sections).toEqual(["# KPIs", "# Highlights", "# Daily", "# MRR movements", "# Funnel (this month's sign-ups)", "# Retention (this month's sign-ups)", "# Weekly cohorts", "# Unit economics", "# AI cost by feature", "# Top channels"]);
    const mrrIdx = rows.findIndex((r) => r[0] === "# MRR movements");
    expect(rows[mrrIdx + 2]).toEqual(["(no data)"]);
  });
});
