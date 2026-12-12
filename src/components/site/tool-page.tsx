import Link from "next/link";
import type { ReactNode } from "react";
import { PostCard } from "@/components/site/blog";
import { Markdown } from "@/components/site/markdown";
import { Breadcrumbs, Container, CtaBand, Faq, H1, JsonLd, Lead } from "@/components/site/ui";
import { SITE_URL } from "@/lib/site/config";
import { getPostsBySlug } from "@/lib/site/content";
import { breadcrumbLd, faqLd } from "@/lib/site/seo";
import { TOOLS } from "@/lib/site/tools";

/** Shared layout for the free calculators: hero, tool, explainer, FAQ, guides, other tools. */
export function ToolPage({ path, name, title, lead, tool, body, faq, posts, cta }: { path: string; name: string; title: string; lead: string; tool: ReactNode; body: string; faq: Array<{ q: string; a: string }>; posts: string[]; cta: { title: string; body: string } }) {
  const crumbs = [
    { href: "/", label: "Home" },
    { href: "/tools", label: "Free tools" },
    { href: path, label: name },
  ];
  const appLd = { "@context": "https://schema.org", "@type": "WebApplication", name, url: `${SITE_URL}${path}`, applicationCategory: "HealthApplication", operatingSystem: "Any", offers: { "@type": "Offer", price: "0", priceCurrency: "USD" } };
  return (
    <>
      <JsonLd data={[appLd, breadcrumbLd(crumbs), faqLd(faq)]} />
      <section className="bg-[linear-gradient(180deg,#eef4fe,#ffffff)] pb-8 pt-10 sm:pt-14">
        <Container className="max-w-5xl">
          <Breadcrumbs items={crumbs} />
          <H1 className="mt-8 text-[#0a1b4d] sm:text-[52px]">{title}</H1>
          <Lead className="mt-4 max-w-2xl">{lead}</Lead>
        </Container>
      </section>
      <section className="pb-10">
        <Container className="max-w-5xl">{tool}</Container>
      </section>
      <section className="py-10">
        <Container className="max-w-3xl">
          <Markdown>{body}</Markdown>
        </Container>
      </section>
      <Faq items={faq} />
      <section className="border-t border-[#e2e8f2] bg-[#f7f9fc] py-16">
        <Container>
          <h2 className="font-display text-2xl font-bold">Related guides</h2>
          <div className="mt-8 grid gap-6 md:grid-cols-3">
            {getPostsBySlug(posts)
              .slice(0, 3)
              .map((p) => (
                <PostCard key={p.slug} post={p} compact />
              ))}
          </div>
          <h2 className="font-display mt-14 text-2xl font-bold">More free tools</h2>
          <div className="mt-6 grid gap-4 sm:grid-cols-3">
            {TOOLS.filter((t) => t.href !== path).map((t) => (
              <Link key={t.href} href={t.href} className="group rounded-[24px] bg-white p-6 ring-1 ring-[#e2e8f2] transition hover:-translate-y-0.5">
                <p className="text-lg font-bold group-hover:text-[#0066f5]">{t.name}</p>
                <p className="mt-1 text-[15px] text-[#4a5878]">{t.short}</p>
              </Link>
            ))}
          </div>
        </Container>
      </section>
      <CtaBand title={cta.title} body={cta.body} />
    </>
  );
}
