import type { Block, TemplateCategory } from "./blocks";
import { applyMerge, escapeHtml, type MergeValues } from "./merge";

/**
 * Template blocks → subject, preheader, inline-styled responsive HTML and
 * plain text. Pure (unit-tested): every environment value comes in via opts.
 */
export const BRAND_BLUE = "#0066f5";
const INK = "#0f172a";
const MUTED = "#64748b";
const LINE = "#e2e8f0";
const BG = "#f4f7fb";
const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

/** Stands in for the real address in previews and test sends, which don't legally need it. */
export const POSTAL_PLACEHOLDER = "[mailing address goes here]";
/** The address is small and last, but stays readable: the law needs it to be there, not hidden. */
const FINE_PRINT = "#7c8aa0";

export interface RenderableTemplate {
  subject: string;
  preheader?: string | null;
  blocks: Block[];
  category: TemplateCategory;
}

export interface RenderOptions {
  /** App origin, e.g. https://app.pointandeat.com (logo and relative image URLs). */
  appUrl: string;
  /**
   * COMPANY_POSTAL_ADDRESS. Required for real marketing sends, and used nowhere
   * else: it may be a home address, so previews and tests show a placeholder.
   */
  postalAddress: string | null | undefined;
  /** Signed one-click unsubscribe page URL (marketing only). */
  unsubscribeUrl?: string | null;
  /** Editor previews and test sends: always show the placeholder, never the real address. */
  preview?: boolean;
}

export interface RenderedEmail {
  subject: string;
  preheader: string;
  html: string;
  text: string;
}

export class MissingPostalAddressError extends Error {
  constructor() {
    super("COMPANY_POSTAL_ADDRESS is required for marketing email.");
  }
}

/** Only http(s)/mailto links survive; anything else becomes "#". */
export function safeUrl(raw: string, appUrl: string): string {
  const v = raw.trim();
  if (!v) return "#";
  if (/^mailto:/i.test(v)) return v;
  if (v.startsWith("/")) return appUrl.replace(/\/$/, "") + v;
  try {
    const u = new URL(v);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : "#";
  } catch {
    return "#";
  }
}

function paragraphHtml(textHtml: string): string {
  return textHtml.replace(/\r?\n/g, "<br>");
}

function blockHtml(b: Block, values: MergeValues, appUrl: string): string {
  switch (b.type) {
    case "heading": {
      const size = b.level === 2 ? 20 : 26;
      return `<tr><td style="padding:8px 32px 4px;font-family:${FONT};font-size:${size}px;line-height:1.25;font-weight:700;color:${INK};">${applyMerge(b.text, values, { html: true })}</td></tr>`;
    }
    case "paragraph":
      return `<tr><td style="padding:6px 32px;font-family:${FONT};font-size:16px;line-height:1.6;color:${INK};">${paragraphHtml(applyMerge(b.text, values, { html: true }))}</td></tr>`;
    case "button": {
      const href = escapeHtml(safeUrl(applyMerge(b.url, values, { html: false }), appUrl));
      const label = applyMerge(b.label, values, { html: true });
      return `<tr><td style="padding:14px 32px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td style="border-radius:12px;background:${BRAND_BLUE};"><a href="${href}" target="_blank" style="display:inline-block;padding:13px 24px;font-family:${FONT};font-size:16px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:12px;">${label}</a></td></tr></table></td></tr>`;
    }
    case "image": {
      const src = safeUrl(applyMerge(b.src, values, { html: false }), appUrl);
      if (src === "#" || src.startsWith("mailto:")) return "";
      const w = b.width ?? 536;
      return `<tr><td style="padding:10px 32px;"><img src="${escapeHtml(src)}" alt="${applyMerge(b.alt, values, { html: true })}" width="${w}" style="display:block;width:100%;max-width:${w}px;height:auto;border:0;border-radius:12px;"></td></tr>`;
    }
    case "divider":
      return `<tr><td style="padding:14px 32px;"><div style="border-top:1px solid ${LINE};font-size:0;line-height:0;">&nbsp;</div></td></tr>`;
    case "spacer":
      return `<tr><td style="height:${b.height}px;font-size:0;line-height:0;">&nbsp;</td></tr>`;
  }
}

function blockText(b: Block, values: MergeValues, appUrl: string): string | null {
  switch (b.type) {
    case "heading":
      return applyMerge(b.text, values, { html: false });
    case "paragraph":
      return applyMerge(b.text, values, { html: false });
    case "button":
      return `${applyMerge(b.label, values, { html: false })}: ${safeUrl(applyMerge(b.url, values, { html: false }), appUrl)}`;
    case "image":
      return b.alt ? `[${applyMerge(b.alt, values, { html: false })}]` : null;
    case "divider":
      return "———";
    case "spacer":
      return null;
  }
}

export function renderEmail(tpl: RenderableTemplate, values: MergeValues, opts: RenderOptions): RenderedEmail {
  const appUrl = opts.appUrl.replace(/\/$/, "");
  const marketing = tpl.category === "marketing";
  const address = opts.postalAddress?.trim().replace(/\s*\r?\n\s*/g, ", ") || null;
  if (marketing && !address && !opts.preview) throw new MissingPostalAddressError();
  const postal = opts.preview ? POSTAL_PLACEHOLDER : address;
  const subject = applyMerge(tpl.subject, values, { html: false }).replace(/[\r\n]+/g, " ").trim();
  const preheader = applyMerge(tpl.preheader ?? "", values, { html: false }).replace(/[\r\n]+/g, " ").trim();
  const unsubscribeUrl = opts.unsubscribeUrl ?? "#";

  const footerHtml = marketing
    ? `You're getting this because you have a Point &amp; Eat account.<br><a href="${escapeHtml(unsubscribeUrl)}" style="color:${MUTED};text-decoration:underline;">Unsubscribe</a> from these emails.<div style="padding-top:20px;font-size:10px;line-height:1.5;color:${FINE_PRINT};">Point &amp; Eat, ${escapeHtml(postal!)}</div>`
    : `This is a service email about your Point &amp; Eat account.`;

  const body = tpl.blocks.map((b) => blockHtml(b, values, appUrl)).join("\n");
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light">
<meta name="format-detection" content="telephone=no,date=no,address=no,email=no,url=no">
<title>${escapeHtml(subject)}</title>
<style>
a[x-apple-data-detectors] { color: inherit !important; text-decoration: none !important; font-size: inherit !important; }
@media (max-width: 620px) {
  .pe-container { width: 100% !important; }
  .pe-card { border-radius: 0 !important; }
}
</style>
</head>
<body style="margin:0;padding:0;background:${BG};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">${escapeHtml(preheader)}${"&nbsp;&zwnj;".repeat(30)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${BG};">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" class="pe-container" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px;">
<tr><td style="padding:4px 8px 16px;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
<td style="vertical-align:middle;"><img src="${escapeHtml(appUrl)}/icons/icon-192.png" width="36" height="36" alt="Point &amp; Eat" style="display:block;border:0;border-radius:9px;"></td>
<td style="vertical-align:middle;padding-left:10px;font-family:${FONT};font-size:18px;font-weight:800;font-style:italic;color:${BRAND_BLUE};">Point &amp; Eat</td>
</tr></table>
</td></tr>
<tr><td class="pe-card" style="background:#ffffff;border:1px solid ${LINE};border-radius:16px;padding:20px 0;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
${body}
</table>
</td></tr>
<tr><td style="padding:18px 24px;font-family:${FONT};font-size:12px;line-height:1.6;color:${MUTED};text-align:center;">${footerHtml}</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;

  const lines = tpl.blocks.map((b) => blockText(b, values, appUrl)).filter((l): l is string => l !== null);
  const footerText = marketing
    ? `You're getting this because you have a Point & Eat account.\nUnsubscribe: ${unsubscribeUrl}\n\nPoint & Eat, ${postal}`
    : "This is a service email about your Point & Eat account.";
  const text = `${lines.join("\n\n")}\n\n—\n${footerText}\n`;

  return { subject, preheader, html, text };
}
