import { SITE_URL } from "@/lib/site/config";

// pointandeat.com/robots.txt (the proxy rewrites it here).
export function GET() {
  return new Response(`User-agent: *\nAllow: /\n\nSitemap: ${SITE_URL}/sitemap.xml\n`, { headers: { "content-type": "text/plain; charset=utf-8" } });
}
