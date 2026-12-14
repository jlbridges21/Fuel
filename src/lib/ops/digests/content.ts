/**
 * Builds admin digest and alert messages (email HTML + text, push) from
 * already-computed metrics. Pure: no I/O, so tests can check the output.
 */
import type { RevenueSummary } from "../billing/metrics";
import { fmtNum, fmtPct, fmtUsd } from "../format";
import type { KpiSummary } from "../metrics";
import type { AlertMessage } from "./alerts";
import type { DigestPeriod } from "./schedule";

export interface DigestMetric {
  label: string;
  value: string;
  /** "+12% vs previous" style text, or null. */
  change: string | null;
  /** Whether the change is good (true), bad (false) or neutral (null). */
  good: boolean | null;
  /** Host-relative admin path. */
  path: string;
}

export interface DigestContent {
  subject: string;
  heading: string;
  metrics: DigestMetric[];
  sources: Array<{ source: string; signups: number; paid: number }>;
  /** Host-relative path of the "open the dashboard" button. */
  ctaPath: string;
  ctaLabel: string;
}

export interface RenderedMessage {
  subject: string;
  html: string;
  text: string;
  push: { title: string; body: string; url: string };
}

type KpiInput = Pick<
  KpiSummary,
  "newSignups" | "activeTrials" | "paidConversions" | "trialToPaid" | "mrrUsd" | "netRevenueUsd" | "churnedSubscribers" | "churnRate" | "aiSpendUsd" | "grossMargin" | "emailsSent" | "emailOpenRate" | "topSources"
>;
type RevenueInput = Pick<RevenueSummary, "current" | "previous" | "hasData"> | null;

const FREQ_NAME = { daily: "Daily", weekly: "Weekly", monthly: "Monthly" } as const;

function change(cur: number | null | undefined, prev: number | null | undefined, goodWhenUp: boolean, mode: "pct" | "usd" | "pts" = "pct"): { change: string | null; good: boolean | null } {
  if (cur === null || cur === undefined || prev === null || prev === undefined || !Number.isFinite(cur) || !Number.isFinite(prev)) return { change: null, good: null };
  const diff = cur - prev;
  if (Math.abs(diff) < 1e-9) return { change: "no change", good: null };
  const sign = diff > 0 ? "+" : "−";
  let text: string;
  if (mode === "usd") text = `${sign}${fmtUsd(Math.abs(diff), { cents: Math.abs(diff) < 100 })}`;
  else if (mode === "pts") text = `${sign}${(Math.abs(diff) * 100).toFixed(1).replace(/\.0$/, "")} pts`;
  else {
    if (prev === 0) return { change: `${sign}${fmtNum(Math.abs(diff))} (from 0)`, good: diff > 0 === goodWhenUp };
    text = `${sign}${fmtPct(Math.abs(diff / prev), 0)}`;
  }
  return { change: `${text} vs previous`, good: diff > 0 === goodWhenUp };
}

/** The numbers in a digest, each linking into the dashboard. */
export function buildDigestContent(period: DigestPeriod, k: KpiInput, rev: RevenueInput): DigestContent {
  const revCur = rev?.hasData ? rev.current : null;
  const revPrev = rev?.hasData ? rev.previous : null;
  const mrr = revCur ? revCur.mrr : k.mrrUsd.current;
  const mrrPrev = revCur ? revCur.mrrStart : k.mrrUsd.previous;
  const net = revCur ? revCur.netUsd : k.netRevenueUsd.current;
  const netPrev = revCur ? (revPrev?.netUsd ?? null) : k.netRevenueUsd.previous;
  const churned = revCur ? revCur.churnedSubscribers : k.churnedSubscribers.current;
  const churnRate = revCur ? revCur.logoChurn : k.churnRate.current;
  const churnPrev = revCur ? (revPrev?.logoChurn ?? null) : k.churnRate.previous;

  const metrics: DigestMetric[] = [
    { label: "New sign-ups", value: fmtNum(k.newSignups.current), path: "/funnel", ...change(k.newSignups.current, k.newSignups.previous, true) },
    { label: "Active trials (now)", value: fmtNum(k.activeTrials.current), path: "/users", change: null, good: null },
    {
      label: "Trial → paid conversions",
      value: `${fmtNum(k.paidConversions.current)}${k.trialToPaid.current !== null ? ` · ${fmtPct(k.trialToPaid.current)} of sign-ups` : ""}`,
      path: "/funnel",
      ...change(k.paidConversions.current, k.paidConversions.previous, true),
    },
    { label: "MRR", value: fmtUsd(mrr, { cents: true }), path: "/revenue", ...change(mrr, mrrPrev, true, "usd") },
    { label: "Net revenue", value: fmtUsd(net, { cents: true }), path: "/revenue", ...change(net, netPrev, true) },
    {
      label: "Churn",
      value: `${fmtNum(churned)} subscriber${churned === 1 ? "" : "s"}${churnRate !== null ? ` · ${fmtPct(churnRate)}` : ""}`,
      path: "/revenue",
      ...change(churnRate, churnPrev, false, "pts"),
    },
    { label: "AI spend", value: fmtUsd(k.aiSpendUsd.current, { cents: true }), path: "/unit-economics", ...change(k.aiSpendUsd.current, k.aiSpendUsd.previous, false) },
    { label: "Gross margin", value: fmtPct(k.grossMargin.current), path: "/unit-economics", ...change(k.grossMargin.current, k.grossMargin.previous, true, "pts") },
    {
      label: "Emails sent · open rate",
      value: `${fmtNum(k.emailsSent.current)} · ${fmtPct(k.emailOpenRate.current)}`,
      path: "/messages",
      ...change(k.emailsSent.current, k.emailsSent.previous, true),
    },
  ];
  const name = FREQ_NAME[period.frequency];
  const monthly = period.frequency === "monthly" && period.month;
  return {
    subject: `Point & Eat ${name.toLowerCase()} digest — ${period.label}: ${fmtNum(k.newSignups.current)} sign-ups, ${fmtNum(k.paidConversions.current)} new paid`,
    heading: `${name} digest · ${period.label}`,
    metrics,
    sources: (k.topSources ?? []).slice(0, 5),
    ctaPath: monthly ? `/reports/${period.month}` : "/",
    ctaLabel: monthly ? `Open the ${period.label} business report` : "Open the dashboard",
  };
}

// ---------------------------------------------------------------- rendering

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

const BRAND = "#0066f5";

function layout(title: string, inner: string, adminUrl: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:0;background:#f4f6fa;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f6fa;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:16px;border:1px solid #e2e8f0">
<tr><td style="padding:20px 24px;border-bottom:1px solid #e2e8f0;font-size:15px;font-weight:700"><span style="color:${BRAND}">Point &amp; Eat</span> <span style="color:#64748b;font-weight:600">Admin</span></td></tr>
<tr><td style="padding:20px 24px">${inner}</td></tr>
<tr><td style="padding:14px 24px;border-top:1px solid #e2e8f0;font-size:12px;color:#64748b">You get this because of your admin notification settings. Change them at <a href="${escapeHtml(adminUrl)}/settings/notifications" style="color:${BRAND}">Settings → My notifications</a>.</td></tr>
</table></td></tr></table></body></html>`;
}

function button(href: string, label: string): string {
  return `<a href="${escapeHtml(href)}" style="display:inline-block;background:${BRAND};color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:10px 18px;border-radius:10px">${escapeHtml(label)}</a>`;
}

/** Digest email + push for one person. */
export function renderDigest(c: DigestContent, adminUrl: string, recipientName?: string | null): RenderedMessage {
  const url = (p: string) => `${adminUrl}${p}`;
  const rows = c.metrics
    .map((m) => {
      const color = m.good === null ? "#64748b" : m.good ? "#0f9d74" : "#dc2626";
      return `<tr><td style="padding:9px 0;border-bottom:1px solid #f1f5f9;font-size:14px;color:#334155"><a href="${escapeHtml(url(m.path))}" style="color:#334155;text-decoration:none">${escapeHtml(m.label)}</a></td>
<td align="right" style="padding:9px 0;border-bottom:1px solid #f1f5f9;font-size:14px"><a href="${escapeHtml(url(m.path))}" style="color:#0f172a;text-decoration:none;font-weight:600">${escapeHtml(m.value)}</a>${m.change ? `<div style="font-size:12px;color:${color}">${escapeHtml(m.change)}</div>` : ""}</td></tr>`;
    })
    .join("");
  const sources = c.sources.length
    ? `<h3 style="margin:22px 0 6px;font-size:14px">Top acquisition sources</h3><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${c.sources
        .map(
          (s) =>
            `<tr><td style="padding:6px 0;font-size:13px;color:#334155"><a href="${escapeHtml(url("/attribution"))}" style="color:#334155;text-decoration:none">${escapeHtml(s.source)}</a></td><td align="right" style="padding:6px 0;font-size:13px">${fmtNum(s.signups)} sign-ups · ${fmtNum(s.paid)} paid</td></tr>`,
        )
        .join("")}</table>`
    : `<p style="margin:18px 0 0;font-size:13px;color:#64748b">No sign-ups with a known source in this period.</p>`;
  const hello = recipientName ? `<p style="margin:0 0 12px;font-size:14px;color:#334155">Hi ${escapeHtml(recipientName.split(" ")[0])},</p>` : "";
  const inner = `${hello}<h2 style="margin:0 0 12px;font-size:18px">${escapeHtml(c.heading)}</h2>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows}</table>${sources}
<p style="margin:22px 0 4px">${button(url(c.ctaPath), c.ctaLabel)}</p>`;
  const text = [
    c.heading,
    "",
    ...c.metrics.map((m) => `${m.label}: ${m.value}${m.change ? ` (${m.change})` : ""} — ${url(m.path)}`),
    "",
    c.sources.length ? "Top acquisition sources:" : "No sign-ups with a known source in this period.",
    ...c.sources.map((s) => `- ${s.source}: ${s.signups} sign-ups, ${s.paid} paid`),
    "",
    `${c.ctaLabel}: ${url(c.ctaPath)}`,
    "",
    `Change your notification settings: ${url("/settings/notifications")}`,
  ].join("\n");
  const pick = (label: string) => c.metrics.find((m) => m.label === label)?.value ?? "—";
  return {
    subject: c.subject,
    html: layout(c.subject, inner, adminUrl),
    text,
    push: { title: c.heading, body: `${pick("New sign-ups")} sign-ups · MRR ${pick("MRR")} · net ${pick("Net revenue")}`, url: url(c.ctaPath) },
  };
}

/** Alert email + push. */
export function renderAlert(a: AlertMessage, adminUrl: string): RenderedMessage {
  const link = `${adminUrl}${a.path}`;
  const inner = `<h2 style="margin:0 0 10px;font-size:18px">${escapeHtml(a.title)}</h2>
<p style="margin:0 0 12px;font-size:14px;color:#334155">${escapeHtml(a.body)}</p>
${a.lines.length ? `<ul style="margin:0 0 16px;padding-left:18px;font-size:13px;color:#334155">${a.lines.map((l) => `<li style="margin:3px 0">${escapeHtml(l)}</li>`).join("")}</ul>` : ""}
<p style="margin:8px 0 4px">${button(link, "Open in admin")}</p>
<p style="margin:12px 0 0;font-size:12px;color:#64748b">This alert won't repeat for 24 hours.</p>`;
  return {
    subject: `[Alert] ${a.title}`,
    html: layout(a.title, inner, adminUrl),
    text: [a.title, "", a.body, "", ...a.lines.map((l) => `- ${l}`), "", `Open in admin: ${link}`, "", "This alert won't repeat for 24 hours."].join("\n"),
    push: { title: a.title, body: a.body.slice(0, 180), url: link },
  };
}
