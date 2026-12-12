import Image from "next/image";
import Link from "next/link";
import { Container, CtaBand, PageHero } from "@/components/site/ui";
import { PhonePanel } from "@/components/site/phone";
import { GOALS, GOAL_MEDIA } from "@/lib/site/goals";
import { pageMeta } from "@/lib/site/seo";

export const metadata = pageMeta({
  title: "Who Point & Eat is for: weight loss, muscle, running and more",
  description: "Point & Eat helps you track food for your goal: losing weight, building muscle, bulking, cutting, running, eating more protein or just eating healthier.",
  path: "/for",
});

export default function GoalsHub() {
  return (
    <>
      <PageHero eyebrow="Your goal" title="One app. Whatever you're working toward." lead="Point & Eat estimates calories and macros from a photo. What you do with them is up to you. Pick your goal to see how it fits." />
      <section className="py-12 sm:py-20">
        <Container>
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {GOALS.map((g) => (
              <Link key={g.slug} href={`/for/${g.slug}`} className="group overflow-hidden rounded-[28px] bg-white ring-1 ring-[#e2e8f2] transition hover:-translate-y-0.5 hover:shadow-[0_30px_50px_-30px_rgb(10_27_77/0.45)]">
                {"people" in GOAL_MEDIA[g.slug].hero ? (
                  <div className="relative aspect-[16/10] overflow-hidden">
                    <Image src={(GOAL_MEDIA[g.slug].hero as { people: { src: string; alt: string } }).people.src} alt={(GOAL_MEDIA[g.slug].hero as { people: { src: string; alt: string } }).people.alt} fill sizes="(max-width: 640px) 100vw, 380px" className="object-cover transition duration-500 group-hover:scale-[1.03]" />
                  </div>
                ) : (
                  <PhonePanel phones={(GOAL_MEDIA[g.slug].hero as { phones: Array<{ src: string; alt: string }> }).phones.slice(0, 1)} className="aspect-[16/10] rounded-none ring-0" />
                )}
                <div className="p-6">
                  <p className="text-[13px] font-semibold uppercase tracking-[0.12em] text-[#0066f5]">{g.eyebrow}</p>
                  <h2 className="mt-1 text-xl font-bold group-hover:text-[#0066f5]">{g.title}</h2>
                  <p className="mt-2 text-[15px] leading-relaxed text-[#4a5878]">{g.short}</p>
                </div>
              </Link>
            ))}
          </div>
        </Container>
      </section>
      <CtaBand title="Start with a photo." body="Point your camera at your plate and see the calories and macros in seconds." />
    </>
  );
}
