import type { MetadataRoute } from "next";

// The app (app.pointandeat.com) is private and stays out of search engines.
// pointandeat.com serves its own robots.txt from src/app/site/robots.txt.
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", disallow: "/" } };
}
