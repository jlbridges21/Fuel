/**
 * Which host serves what. One deployment answers both domains:
 *   pointandeat.com (and www.)  → the marketing site (pages under src/app/site)
 *   admin.pointandeat.com       → the founder/staff admin platform (pages under src/app/ops)
 *   everything else             → the app (app.pointandeat.com, the vercel.app URL, localhost)
 * Locally, open http://site.localhost:3000 to see the marketing site and
 * http://admin.localhost:3000 to see the admin platform.
 * No imports: this runs in the proxy.
 */
export const MARKETING_APEX = "pointandeat.com";

export function isMarketingHost(host: string | null | undefined): boolean {
  if (!host) return false;
  const h = host.split(":")[0].toLowerCase();
  return h === MARKETING_APEX || h === `www.${MARKETING_APEX}` || h.startsWith("site.");
}

export const ADMIN_HOST = `admin.${MARKETING_APEX}`;

export function isAdminHost(host: string | null | undefined): boolean {
  if (!host) return false;
  const h = host.split(":")[0].toLowerCase();
  return h === ADMIN_HOST || h.startsWith("admin.");
}

/** Where the admin platform lives, as seen from a given app host (local dev keeps its port). */
export function adminOrigin(host: string | null | undefined, configured?: string): string {
  const h = (host ?? "").toLowerCase();
  const name = h.split(":")[0];
  if (name === "localhost" || name === "127.0.0.1" || name.endsWith(".localhost")) {
    const port = h.includes(":") ? `:${h.split(":")[1]}` : "";
    return `http://admin.localhost${port}`;
  }
  return (configured || `https://${ADMIN_HOST}`).replace(/\/$/, "");
}
