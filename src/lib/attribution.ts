/**
 * First-touch marketing attribution (pointandeat.com → app sign-up).
 *
 * The marketing site stores the first visit's UTM tags, external referrer,
 * landing path and blog slug in a first-party cookie (`pe_attr`, scoped to
 * .pointandeat.com, 90 days). When the signed-up user first calls
 * POST /api/events, the server copies it into public.user_attribution.
 * No third-party scripts, nothing personal: just where the visit came from.
 *
 * Shared by the browser (capture) and the server (parse); keep it dependency-free.
 */

export const ATTRIBUTION_COOKIE = "pe_attr";
export const ATTRIBUTION_MAX_AGE_DAYS = 90;

export interface Attribution {
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_content: string | null;
  utm_term: string | null;
  /** External referrer without query/hash (origin + path). */
  referrer: string | null;
  referrer_host: string | null;
  landing_path: string | null;
  blog_slug: string | null;
  /** ISO time of the first visit. */
  first_seen_at: string | null;
}

/** Column limits in public.user_attribution, tightened a little to keep the cookie small. */
export const ATTRIBUTION_LIMITS: Record<keyof Attribution, number> = {
  utm_source: 100,
  utm_medium: 100,
  utm_campaign: 150,
  utm_content: 150,
  utm_term: 150,
  referrer: 300,
  referrer_host: 200,
  landing_path: 300,
  blog_slug: 200,
  first_seen_at: 40,
};

const KEYS = Object.keys(ATTRIBUTION_LIMITS) as Array<keyof Attribution>;

/** Short cookie keys ↔ field names. */
const SHORT: Record<keyof Attribution, string> = {
  utm_source: "s",
  utm_medium: "m",
  utm_campaign: "c",
  utm_content: "ct",
  utm_term: "t",
  referrer: "r",
  referrer_host: "rh",
  landing_path: "lp",
  blog_slug: "b",
  first_seen_at: "ts",
};

/** Trim, drop control characters, cap length; empty → null. */
export function cleanValue(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const s = v.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, max);
  return s ? s : null;
}

export function emptyAttribution(): Attribution {
  return Object.fromEntries(KEYS.map((k) => [k, null])) as unknown as Attribution;
}

/** Sanitise every field to its limit; validates the timestamp and slug format. */
export function sanitizeAttribution(input: Partial<Record<keyof Attribution, unknown>>): Attribution {
  const out = emptyAttribution();
  for (const k of KEYS) out[k] = cleanValue(input[k], ATTRIBUTION_LIMITS[k]);
  if (out.first_seen_at && Number.isNaN(new Date(out.first_seen_at).getTime())) out.first_seen_at = null;
  if (out.blog_slug && !/^[a-z0-9][a-z0-9-]*$/i.test(out.blog_slug)) out.blog_slug = null;
  if (out.landing_path && !out.landing_path.startsWith("/")) out.landing_path = null;
  if (out.referrer && !/^https?:\/\//i.test(out.referrer)) out.referrer = null;
  if (out.referrer_host) out.referrer_host = out.referrer_host.toLowerCase();
  return out;
}

/** True when nothing but the timestamp is set. */
export function isEmptyAttribution(a: Attribution): boolean {
  return KEYS.every((k) => k === "first_seen_at" || a[k] === null);
}

/** Shorten `v` until its encoded form fits in `max` bytes (non-ASCII text encodes to several bytes per character). */
function fitEncoded(v: string, max: number): string {
  let chars = Array.from(v);
  while (chars.length && encodeURIComponent(JSON.stringify(chars.join(""))).length > max) chars = chars.slice(0, Math.max(0, chars.length - Math.max(1, Math.ceil(chars.length / 10))));
  return chars.join("");
}

/** Cookie value (URI-encoded JSON with short keys, nulls dropped). Always well under 4 KB. */
export function serializeAttribution(a: Attribution): string {
  const o: Record<string, string> = {};
  for (const k of KEYS) {
    const v = a[k] === null ? "" : fitEncoded(a[k] as string, ATTRIBUTION_LIMITS[k] + 6);
    if (v) o[SHORT[k]] = v;
  }
  return encodeURIComponent(JSON.stringify(o));
}

/** Parse a cookie value. Returns null for anything missing or malformed. */
export function parseAttributionCookie(raw: string | null | undefined): Attribution | null {
  if (!raw || raw.length > 4000) return null;
  try {
    let text = raw;
    try {
      text = decodeURIComponent(raw);
    } catch {
      return null;
    }
    const o = JSON.parse(text) as unknown;
    if (!o || typeof o !== "object" || Array.isArray(o)) return null;
    const rec = o as Record<string, unknown>;
    const a = sanitizeAttribution(Object.fromEntries(KEYS.map((k) => [k, rec[SHORT[k]]])));
    return isEmptyAttribution(a) && !a.first_seen_at ? null : a;
  } catch {
    return null;
  }
}

/** /blog/<slug> (one segment) → slug. */
export function blogSlugFromPath(path: string): string | null {
  const m = /^\/blog\/([a-z0-9][a-z0-9-]*)\/?$/i.exec(path);
  return m ? m[1].toLowerCase() : null;
}

/** Host without a leading "www.". */
export function bareHost(host: string): string {
  return host.toLowerCase().replace(/^www\./, "");
}

/** Is `refHost` one of ours (same site or any *.pointandeat.com)? */
export function isInternalHost(refHost: string, currentHost: string): boolean {
  const r = bareHost(refHost);
  const c = bareHost(currentHost);
  return r === c || r === "pointandeat.com" || r.endsWith(".pointandeat.com");
}

/**
 * Build the first-touch record from a page view. `href` is the full landing
 * URL, `referrer` is document.referrer (internal referrers are ignored).
 */
export function captureAttribution(href: string, referrer: string, now = new Date()): Attribution {
  const url = new URL(href);
  const q = url.searchParams;
  let ref: string | null = null;
  let refHost: string | null = null;
  if (referrer) {
    try {
      const r = new URL(referrer);
      if (/^https?:$/.test(r.protocol) && !isInternalHost(r.hostname, url.hostname)) {
        ref = `${r.origin}${r.pathname}`;
        refHost = bareHost(r.hostname);
      }
    } catch {
      /* ignore malformed referrers */
    }
  }
  return sanitizeAttribution({
    utm_source: q.get("utm_source"),
    utm_medium: q.get("utm_medium"),
    utm_campaign: q.get("utm_campaign"),
    utm_content: q.get("utm_content"),
    utm_term: q.get("utm_term"),
    referrer: ref,
    referrer_host: refHost,
    landing_path: url.pathname,
    blog_slug: blogSlugFromPath(url.pathname),
    first_seen_at: now.toISOString(),
  });
}

/** Full Set-Cookie style string for document.cookie. */
export function attributionCookieString(a: Attribution, hostname: string, secure: boolean): string {
  const parts = [`${ATTRIBUTION_COOKIE}=${serializeAttribution(a)}`, "Path=/", `Max-Age=${ATTRIBUTION_MAX_AGE_DAYS * 86400}`, "SameSite=Lax"];
  const h = hostname.toLowerCase();
  if (h === "pointandeat.com" || h.endsWith(".pointandeat.com")) parts.push("Domain=.pointandeat.com");
  if (secure) parts.push("Secure");
  return parts.join("; ");
}
