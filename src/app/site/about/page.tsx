import Image from "next/image";
import { Container, CtaBand, Eyebrow, H2, Lead, PageHero } from "@/components/site/ui";
import { COMPANY } from "@/lib/site/config";
import { pageMeta } from "@/lib/site/seo";

export const metadata = pageMeta({
  title: "About us",
  description: "Point & Eat is built by a father and son who wanted food tracking that takes seconds, not minutes, and treats what you eat as private.",
  path: "/about",
  image: "/og/about.png",
});

const VALUES = [
  { title: "Seconds, not minutes", body: "If logging a meal is a chore, people stop. Every screen in Point & Eat is built to get you back to your food." },
  { title: "Honest numbers", body: "A photo can't see everything. We label estimates as estimates, show our work item by item, and make everything editable." },
  { title: "Your data is yours", body: "No ads, no selling your information. Export it or delete it whenever you want." },
  { title: "Every goal counts", body: "Losing, maintaining, building or just paying attention. Point & Eat isn't only about weight loss." },
];

export default function AboutPage() {
  return (
    <>
      <PageHero eyebrow="About" title="Built by a father and son." lead="We wanted to know what was on our plates without the busywork. So we built it." />
      <section className="py-16 sm:py-24">
        <Container className="grid items-center gap-12 lg:grid-cols-2">
          <div className="relative aspect-[4/3] overflow-hidden rounded-[32px] shadow-[0_30px_60px_-35px_rgb(10_27_77/0.5)]">
            <Image src="/brand/photos/site/about-family.jpg" alt="A family sharing a meal at the kitchen table" fill sizes="(max-width: 1024px) 100vw, 560px" className="object-cover" />
          </div>
          <div className="space-y-5 text-[17px] leading-relaxed text-[#4a5878]">
            <Eyebrow>Our story</Eyebrow>
            <H2 className="text-[#0a1b4d]">Tracking food shouldn&apos;t feel like data entry.</H2>
            <p>Most food trackers ask you to search a database, guess a serving size and type it all in, every meal, every day. It works, until life gets busy and the log goes quiet.</p>
            <p>We started Point &amp; Eat as a father-and-son project with a simple idea: point your phone at your plate and get a useful answer in seconds. Then make it easy to fix that answer when the camera can&apos;t see the butter.</p>
            <p>Point &amp; Eat is made by {COMPANY.legalName}, a small, independent company based in {COMPANY.state}.</p>
          </div>
        </Container>
      </section>
      <section className="bg-[#f7f9fc] py-16 sm:py-24">
        <Container>
          <div className="mx-auto max-w-2xl text-center">
            <Eyebrow>What we believe</Eyebrow>
            <H2 className="mt-3">How we build Point &amp; Eat</H2>
            <Lead className="mt-4">Four rules we check every feature against.</Lead>
          </div>
          <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {VALUES.map((v) => (
              <div key={v.title} className="rounded-[24px] bg-white p-6 ring-1 ring-[#e2e8f2]">
                <h3 className="font-display text-xl font-bold">{v.title}</h3>
                <p className="mt-2 text-[15px] leading-relaxed text-[#4a5878]">{v.body}</p>
              </div>
            ))}
          </div>
        </Container>
      </section>
      <CtaBand title="Come eat with us." body={`Questions or ideas? Write to ${COMPANY.supportEmail}. We read everything.`} />
    </>
  );
}
