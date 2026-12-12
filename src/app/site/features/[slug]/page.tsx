import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumbs, Container, CtaBand, Eyebrow, Faq, GetAppButtons, H1, H2, JsonLd, Lead } from "@/components/site/ui";
import { PRICING } from "@/lib/site/config";
import { FEATURES, getFeature } from "@/lib/site/features";
import { breadcrumbLd, faqLd, pageMeta } from "@/lib/site/seo";

export const dynamicParams = false;
export function generateStaticParams() {
  return FEATURES.map((f) => ({ slug: f.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const f = getFeature((await params).slug);
  if (!f) return {};
  return pageMeta({ title: f.metaTitle, description: f.description, path: `/features/${f.slug}`, image: f.og });
}

export default async function FeaturePage({ params }: { params: Promise<{ slug: string }> }) {
  const f = getFeature((await params).slug);
  if (!f) notFound();
  const crumbs = [
    { href: "/", label: "Home" },
    { href: "/features", label: "Features" },
    { href: `/features/${f.slug}`, label: f.name },
  ];
  const others = FEATURES.filter((o) => o.slug !== f.slug).slice(0, 3);
  return (
    <>
      <JsonLd data={[breadcrumbLd(crumbs), faqLd(f.faq)]} />
      <section className="relative overflow-hidden bg-[linear-gradient(180deg,#eef4fe,#ffffff)]">
        <Container className="grid items-center gap-10 py-12 sm:py-16 lg:grid-cols-2 lg:py-20">
          <div>
            <Breadcrumbs items={crumbs} />
            <Eyebrow>{f.name}</Eyebrow>
            <H1 className="mt-3 text-[#0a1b4d] lg:text-[52px]">{f.title}</H1>
            <Lead className="mt-5">{f.lead}</Lead>
            <GetAppButtons className="mt-8" />
          </div>
          <div className="relative aspect-[4/3] overflow-hidden rounded-[32px] shadow-2xl shadow-[#0a1b4d]/15">
            <Image src={f.image} alt={f.imageAlt} fill priority sizes="(max-width: 1024px) 100vw, 560px" className="object-cover" />
          </div>
        </Container>
      </section>

      <section className="py-16 sm:py-24">
        <Container>
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {f.points.map((p) => (
              <div key={p.title} className="rounded-[24px] border border-[#e2e8f2] bg-white p-6">
                <h2 className="text-lg font-bold">{p.title}</h2>
                <p className="mt-2 text-[15px] leading-relaxed text-[#4a5878]">{p.body}</p>
              </div>
            ))}
          </div>
        </Container>
      </section>

      <section className="bg-[#f7f9fc] py-16 sm:py-24">
        <Container className="max-w-4xl">
          <H2 className="text-center">How to use it</H2>
          <ol className="mt-10 grid gap-5 sm:grid-cols-3">
            {f.steps.map((s, i) => (
              <li key={s} className="rounded-[24px] bg-white p-6 ring-1 ring-[#e2e8f2]">
                <span className="brand-gradient font-display flex h-10 w-10 items-center justify-center rounded-full text-lg font-bold text-white">{i + 1}</span>
                <p className="mt-4 text-[16px] leading-relaxed">{s}</p>
              </li>
            ))}
          </ol>
          <p className="mt-8 text-center text-sm text-[#4a5878]">Calories and nutrients are estimates and can be wrong. Point &amp; Eat is not medical advice.</p>
        </Container>
      </section>

      <Faq items={f.faq} />

      <section className="pb-8">
        <Container>
          <h2 className="font-display text-2xl font-bold">More ways to log</h2>
          <div className="mt-6 grid gap-5 md:grid-cols-3">
            {others.map((o) => (
              <Link key={o.slug} href={`/features/${o.slug}`} className="group rounded-[24px] border border-[#e2e8f2] p-6 transition hover:border-[#0066f5]/40 hover:bg-[#eef4fe]/50">
                <p className="font-bold group-hover:text-[#0066f5]">{o.name}</p>
                <p className="mt-1.5 text-[15px] text-[#4a5878]">{o.short}</p>
              </Link>
            ))}
          </div>
        </Container>
      </section>
      <CtaBand title="Log your next meal in seconds." body={`Start with ${PRICING.freeScans} free scans. No payment needed.`} />
    </>
  );
}
