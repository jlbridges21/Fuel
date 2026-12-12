import type { Metadata } from "next";
import { BRAND, COMPANY, LAUNCH, PRICING, SITE_URL } from "./config";

/** Metadata for a marketing page: canonical URL, Open Graph and X cards. */
export function pageMeta({ title, description, path, image = "/og/home.png", noindex, type = "website", absoluteTitle }: { title: string; description: string; path: string; image?: string; noindex?: boolean; type?: "website" | "article"; absoluteTitle?: boolean }): Metadata {
  const url = `${SITE_URL}${path === "/" ? "" : path}`;
  return {
    title: absoluteTitle || path === "/" || title.length + ` | ${BRAND.name}`.length > 65 ? { absolute: title } : title,
    description,
    alternates: { canonical: url },
    robots: noindex ? { index: false, follow: true } : { index: true, follow: true },
    openGraph: { type, url, siteName: BRAND.name, title, description, images: [{ url: image, width: 1200, height: 630, alt: title }] },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}

export const organizationLd = {
  "@context": "https://schema.org",
  "@type": "Organization",
  name: BRAND.name,
  url: SITE_URL,
  logo: `${SITE_URL}/icons/icon-512.png`,
  email: COMPANY.supportEmail,
};

export const websiteLd = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  name: BRAND.name,
  url: SITE_URL,
  potentialAction: {
    "@type": "SearchAction",
    target: { "@type": "EntryPoint", urlTemplate: `${SITE_URL}/blog/search?q={search_term_string}` },
    "query-input": "required name=search_term_string",
  },
};

export const appLd = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: BRAND.name,
  applicationCategory: "HealthApplication",
  operatingSystem: "iOS",
  description: BRAND.description,
  url: SITE_URL,
  ...(LAUNCH.status === "live" && LAUNCH.appStoreUrl ? { downloadUrl: LAUNCH.appStoreUrl } : {}),
  offers: [
    { "@type": "Offer", price: PRICING.annual.price.replace("$", ""), priceCurrency: "USD", name: "Annual" },
    { "@type": "Offer", price: PRICING.monthly.price.replace("$", ""), priceCurrency: "USD", name: "Monthly" },
  ],
};

export function faqLd(items: Array<{ q: string; a: string }>) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
  };
}

export function breadcrumbLd(items: Array<{ href: string; label: string }>) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((it, i) => ({ "@type": "ListItem", position: i + 1, name: it.label, item: `${SITE_URL}${it.href === "/" ? "" : it.href}` })),
  };
}
