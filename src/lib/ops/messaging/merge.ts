/**
 * Merge tags: {{name}} or {{name|fallback}}. Pure (unit-tested).
 * Values are HTML-escaped when rendering HTML; plain text stays unescaped.
 */
export type MergeValues = Record<string, string | number | null | undefined>;

export const DOWNLOAD_URL = "https://pointandeat.com/download";

const TAG = /\{\{\s*([a-z][a-z0-9_]{0,39})\s*(?:\|([^}]*))?\}\}/gi;

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/**
 * Replace merge tags. Missing/empty values use the fallback (or "").
 * With html: true the whole result is HTML-escaped (literal text, values and
 * fallbacks alike), so the output is safe to put in an HTML body.
 */
export function applyMerge(input: string, values: MergeValues, opts: { html: boolean }): string {
  const esc = opts.html ? escapeHtml : (s: string) => s;
  let out = "";
  let last = 0;
  for (const m of input.matchAll(TAG)) {
    const idx = m.index ?? 0;
    out += esc(input.slice(last, idx));
    const v = values[m[1].toLowerCase()];
    const str = v === null || v === undefined || String(v).trim() === "" ? (m[2] ?? "").trim() : String(v);
    out += esc(str);
    last = idx + m[0].length;
  }
  return out + esc(input.slice(last));
}

/** Merge tags used in a string (lower-cased, unique). */
export function mergeTagsIn(input: string): string[] {
  const out = new Set<string>();
  for (const m of input.matchAll(TAG)) out.add(m[1].toLowerCase());
  return [...out];
}

/** The subset of user_facts the merge values come from. */
export interface MergeFacts {
  display_name?: string | null;
  email?: string | null;
  scans_used?: number | null;
  scans_remaining?: number | null;
  trial_scan_limit?: number | null;
  days_since_signup?: number | null;
  plan?: string | null;
}

export function firstNameOf(displayName: string | null | undefined): string {
  const first = (displayName ?? "").trim().split(/\s+/)[0] ?? "";
  // Don't greet people by an email address or a handle full of digits.
  if (!first || first.includes("@") || /\d{3,}/.test(first)) return "";
  return first.slice(0, 40);
}

const PLAN_LABEL: Record<string, string> = { trial: "free trial", monthly: "Monthly", annual: "Annual", comp: "complimentary" };

export function mergeValuesFor(facts: MergeFacts | null, ctx: { appUrl: string; vars?: Record<string, string | number> }): MergeValues {
  const f = facts ?? {};
  return {
    first_name: firstNameOf(f.display_name),
    scans_used: f.scans_used ?? null,
    scans_remaining: f.scans_remaining ?? null,
    trial_scan_limit: f.trial_scan_limit ?? null,
    days_since_signup: f.days_since_signup ?? null,
    plan: f.plan ? (PLAN_LABEL[f.plan] ?? f.plan) : null,
    app_url: ctx.appUrl.replace(/\/$/, ""),
    download_url: DOWNLOAD_URL,
    ...(ctx.vars ?? {}),
  };
}

/** Sample values for previews without a user. */
export const SAMPLE_FACTS: MergeFacts = { display_name: "Sam Rivera", scans_used: 12, scans_remaining: 38, trial_scan_limit: 50, days_since_signup: 4, plan: "trial" };
