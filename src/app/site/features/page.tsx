import Image from "next/image";
import Link from "next/link";
import { Container, CtaBand, PageHero, GetAppButtons } from "@/components/site/ui";
import { PRICING } from "@/lib/site/config";
import { FEATURES } from "@/lib/site/features";
import { pageMeta } from "@/lib/site/seo";

export const metadata = pageMeta({
  title: "Features",
  description: "Photo scan, label and barcode scan, voice and text logging, restaurant nutrition, personal targets and progress trends. Every way to log food in seconds.",
  path: "/features",
  image: "/og/features.png",
});

export default function FeaturesPage() {
  return (
    <>
      <PageHero eyebrow="Features" title="Every way to log a meal, in seconds." lead="Snap it, scan it, say it or pick it from a menu. Point & Eat estimates the calories and macros and keeps your day on track.">
        <GetAppButtons />
      </PageHero>
      <section className="py-16 sm:py-24">
        <Container className="space-y-20 sm:space-y-28">
          {FEATURES.map((f, i) => (
            <div key={f.slug} className="grid items-center gap-10 lg:grid-cols-2">
              <div className={i % 2 ? "lg:order-2" : ""}>
                <div className="relative aspect-[4/3] overflow-hidden rounded-[32px] shadow-[0_30px_60px_-35px_rgb(10_27_77/0.5)]">
                  <Image src={f.image} alt={f.imageAlt} fill sizes="(max-width: 1024px) 100vw, 560px" className="object-cover" />
                </div>
              </div>
              <div>
                <p className="text-[13px] font-semibold uppercase tracking-[0.14em] text-[#0066f5]">{f.name}</p>
                <h2 className="font-display mt-3 text-3xl font-bold leading-tight sm:text-[40px]">{f.title}</h2>
                <p className="mt-4 text-lg leading-relaxed text-[#4a5878]">{f.lead}</p>
                <ul className="mt-6 grid gap-4 sm:grid-cols-2">
                  {f.points.slice(0, 4).map((p) => (
                    <li key={p.title}>
                      <p className="font-semibold">{p.title}</p>
                      <p className="mt-1 text-[15px] leading-relaxed text-[#4a5878]">{p.body}</p>
                    </li>
                  ))}
                </ul>
                <Link href={`/features/${f.slug}`} className="mt-6 inline-flex items-center gap-1 text-[15px] font-semibold text-[#0066f5]">
                  More about {f.name.toLowerCase()} <span aria-hidden>→</span>
                </Link>
              </div>
            </div>
          ))}
        </Container>
      </section>
      <CtaBand title="Try it on your next meal." body={`Start with ${PRICING.freeScans} free scans. No payment needed.`} />
    </>
  );
}
