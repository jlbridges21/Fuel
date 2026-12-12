/**
 * Which host serves what. One deployment answers both domains:
 *   pointandeat.com (and www.)  → the marketing site (pages under src/app/site)
 *   everything else             → the app (app.pointandeat.com, the vercel.app URL, localhost)
 * Locally, open http://site.localhost:3000 to see the marketing site.
 * No imports: this runs in the proxy.
 */
export const MARKETING_APEX = "pointandeat.com";

export function isMarketingHost(host: string | null | undefined): boolean {
  if (!host) return false;
  const h = host.split(":")[0].toLowerCase();
  return h === MARKETING_APEX || h === `www.${MARKETING_APEX}` || h.startsWith("site.");
}
