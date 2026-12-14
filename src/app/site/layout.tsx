import type { Metadata } from "next";
import { AttributionCapture } from "@/components/site/attribution";
import { JsonLd, SiteFooter, SiteHeader } from "@/components/site/ui";
import { MobileCtaBar } from "@/components/site/site-nav";
import { BRAND, LAUNCH, PRICING, SITE_URL } from "@/lib/site/config";
import { organizationLd, websiteLd } from "@/lib/site/seo";

/**
 * pointandeat.com — the public marketing site. The proxy rewrites requests for
 * that host to these routes; the app's own pages stay on app.pointandeat.com.
 */
export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: `${BRAND.name} — Calories and macros from a photo`, template: `%s | ${BRAND.name}` },
  description: BRAND.description,
  applicationName: BRAND.name,
  robots: { index: true, follow: true },
  alternates: { types: { "application/rss+xml": [{ url: "/blog/rss.xml", title: `${BRAND.name} blog` }] } },
};

export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-white text-[#0a1b4d] [color-scheme:light]">
      <JsonLd data={[organizationLd, websiteLd]} />
      <AttributionCapture />
      <SiteHeader />
      <main>{children}</main>
      <SiteFooter />
      <MobileCtaBar
        cta={LAUNCH.status === "live" && LAUNCH.appStoreUrl ? { href: LAUNCH.appStoreUrl, label: "Download" } : { href: "/download", label: "Get early access" }}
        note={`Calories and macros from a photo. ${PRICING.freeScans} free scans.`}
      />
    </div>
  );
}
