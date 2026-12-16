import { LEGAL, SITE_URL } from "@/lib/site/config";
import { CATEGORIES, getPosts } from "@/lib/site/content";
import { GOALS } from "@/lib/site/goals";
import { TOOLS } from "@/lib/site/tools";
import { FEATURES } from "@/lib/site/features";
import { CHAINS, allItems } from "@/lib/site/restaurants";

// pointandeat.com/sitemap.xml (the proxy rewrites it here).
export function GET() {
  const pages: Array<[string, number, string?]> = [
    ["/", 1.0],
    ["/features", 0.9],
    ...FEATURES.map((f): [string, number] => [`/features/${f.slug}`, 0.8]),
    ["/for", 0.8],
    ...GOALS.map((g): [string, number] => [`/for/${g.slug}`, 0.9]),
    ["/tools", 0.8],
    ...TOOLS.filter((t) => t.href !== "/calorie-calculator").map((t): [string, number] => [t.href, 0.8]),
    ["/glossary", 0.6],
    ["/how-it-works", 0.8],
    ["/pricing", 0.8],
    ["/calorie-calculator", 0.8],
    ["/restaurants", 0.7],
    ["/restaurants/high-protein", 0.7],
    ["/restaurants/low-calorie", 0.7],
    ...CHAINS.map((c): [string, number] => [`/restaurants/${c.id}`, 0.6]),
    ...allItems().map((r): [string, number] => [r.href, 0.5]),
    ["/blog", 0.8],
    ...CATEGORIES.filter((c) => getPosts().some((p) => p.category === c.name)).map((c): [string, number] => [`/blog/category/${c.slug}`, 0.6]),
    ...getPosts().map((p): [string, number, string] => [`/blog/${p.slug}`, 0.7, p.date]),
    ["/about", 0.5],
    ["/download", 0.6],
    ["/faq", 0.6],
    ["/support", 0.5],
    ["/delete-my-data", 0.3],
    // Legal drafts are noindex until final, so they stay out of the sitemap until then.
    ...(LEGAL.status === "final" ? ["/privacy", "/consumer-health-data-privacy", "/terms", "/subscription-terms", "/disclaimer"].map((p): [string, number] => [p, 0.3]) : []),
  ];
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${pages
    .map(([p, pri, mod]) => `  <url><loc>${SITE_URL}${p === "/" ? "" : p}</loc>${mod ? `<lastmod>${mod}</lastmod>` : ""}<priority>${pri.toFixed(1)}</priority></url>`)
    .join("\n")}\n</urlset>\n`;
  return new Response(xml, { headers: { "content-type": "application/xml; charset=utf-8" } });
}
