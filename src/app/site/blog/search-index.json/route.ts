import { getSearchIndex } from "@/lib/site/content";

// pointandeat.com/blog/search-index.json: built once at build time, loaded by the blog search box.
export const dynamic = "force-static";

export function GET() {
  return Response.json(getSearchIndex(), { headers: { "cache-control": "public, max-age=3600, stale-while-revalidate=86400" } });
}
