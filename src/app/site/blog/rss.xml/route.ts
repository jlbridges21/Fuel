import { BRAND, SITE_URL } from "@/lib/site/config";
import { getPosts } from "@/lib/site/content";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// pointandeat.com/blog/rss.xml
export function GET() {
  const items = getPosts()
    .map((p) => `    <item><title>${esc(p.title)}</title><link>${SITE_URL}/blog/${p.slug}</link><guid>${SITE_URL}/blog/${p.slug}</guid><pubDate>${new Date(`${p.date}T12:00:00Z`).toUTCString()}</pubDate><category>${esc(p.category)}</category><description>${esc(p.description)}</description></item>`)
    .join("\n");
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0">\n  <channel>\n    <title>${esc(BRAND.name)} blog</title>\n    <link>${SITE_URL}/blog</link>\n    <description>Guides to calories, macros, weight loss, muscle and running nutrition.</description>\n    <language>en-us</language>\n${items}\n  </channel>\n</rss>\n`;
  return new Response(xml, { headers: { "content-type": "application/rss+xml; charset=utf-8" } });
}
