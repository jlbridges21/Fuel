import Link from "next/link";
import { AppDemo } from "@/components/site/app-demo";
import { PhonePanel, PhoneTrio } from "@/components/site/phone";
import { RECORDING, SCREEN } from "@/lib/site/app-media";
import { Check, Container, CtaBand, Faq, GetAppButtons, H2, JsonLd, Lead, PageHero } from "@/components/site/ui";
import { PRICING } from "@/lib/site/config";
import { faqLd, pageMeta } from "@/lib/site/seo";

export const metadata = pageMeta({
  title: "How it works",
  description: "Point your camera at a meal, snap a photo, and Point & Eat estimates calories and macros. Review the foods, adjust anything, and log it in seconds.",
  path: "/how-it-works",
  image: "/og/how-it-works.png",
});

const STEPS = [
  {
    word: "Point.",
    title: "Aim at your plate, a label or a barcode",
    body: "Open Point & Eat and tap the camera. Fit the whole plate in the frame. For packaged food, point at the Nutrition Facts label or the barcode instead.",
    tips: ["Good light helps", "Add up to three angles for tricky portions", "No photo? Describe the meal instead"],
    shots: [SCREEN.camera, SCREEN.labelCamera],
  },
  {
    word: "Snap.",
    title: "Get an itemized estimate",
    body: "Point & Eat identifies each food, estimates the portion and works out calories, protein, carbs and fat. Each item is listed on its own line so you can see where the numbers come from.",
    tips: ["Every result is labeled as an estimate", "See calories and macros per item", "Your usual brands and habits are remembered"],
    shots: [SCREEN.analyzing, SCREEN.detail],
  },
  {
    word: "Eat.",
    title: "Adjust, log and enjoy",
    body: "Change a portion, add the dressing, remove what you didn't eat. Tap log and your day updates: calories left, macros, and progress toward your targets.",
    tips: ["Edit anything before or after logging", "Repeat a usual meal with one tap", "Daily totals update instantly"],
    shots: [SCREEN.result, SCREEN.home],
  },
];

const FAQ = [
  { q: "How long does a scan take?", a: "Usually a few seconds, depending on your connection." },
  { q: "What if Point & Eat gets a food wrong?", a: "Tap the item to rename it, change the portion, or remove it. You can also add foods it missed. The totals update as you edit." },
  { q: "Does it work for home-cooked meals?", a: "Yes. Snap the plate, or import a recipe from a web page and log a serving of it." },
  { q: "Do I need an internet connection?", a: "Photo, voice and text estimates need a connection. Food you log without a connection is saved and syncs when you're back online." },
];

export default function HowItWorksPage() {
  return (
    <>
      <JsonLd data={faqLd(FAQ)} />
      <PageHero eyebrow="How it works" title="Point. Snap. Eat." lead="Logging a meal should take less time than eating it. Here's what happens in those few seconds.">
        <GetAppButtons />
      </PageHero>
      <section className="pt-4">
        <Container>
          <div className="rounded-[32px] bg-[radial-gradient(120%_90%_at_50%_0%,#ffffff_0%,#eef4fe_55%,#d6e6fd_100%)] px-5 py-10 ring-1 ring-[#d6e6fd] sm:px-10 lg:py-14">
            <AppDemo className="mx-auto max-w-4xl" />
          </div>
          <p className="mt-4 text-center text-sm text-[#4a5878]">A real scan, start to finish, recorded in the Point &amp; Eat app. Tap a step to jump to it.</p>
        </Container>
      </section>
      <section className="py-16 sm:py-24">
        <Container className="space-y-20 sm:space-y-28">
          {STEPS.map((s, i) => (
            <div key={s.word} className="grid items-center gap-10 lg:grid-cols-2">
              <div className={i % 2 ? "lg:order-2" : ""}>
                <div className="relative">
                  <PhonePanel phones={s.shots} />
                  <span className="brand-gradient font-display absolute left-5 top-5 z-20 flex h-12 w-12 items-center justify-center rounded-full text-xl font-bold text-white shadow-lg">{i + 1}</span>
                </div>
              </div>
              <div>
                <p className="font-display text-5xl font-extrabold text-[#0066f5]">{s.word}</p>
                <H2 className="mt-3 text-[28px] sm:text-[36px]">{s.title}</H2>
                <Lead className="mt-4 text-[17px] sm:text-lg">{s.body}</Lead>
                <ul className="mt-6 space-y-3">
                  {s.tips.map((t) => (
                    <li key={t} className="flex gap-3 text-[16px]">
                      <Check /> {t}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ))}
        </Container>
      </section>
      <section className="overflow-hidden bg-[#f7f9fc] py-16 sm:py-24">
        <Container>
          <div className="mx-auto max-w-2xl text-center">
            <H2>No photo? Three more ways in.</H2>
            <Lead className="mt-4">Describe it in a sentence, scan the label, or pick it from a restaurant menu.</Lead>
          </div>
          <PhoneTrio phones={[SCREEN.labelResult, RECORDING.describe, RECORDING.restaurant]} className="mt-12" />
          <div className="mt-10 flex flex-wrap justify-center gap-3 text-[15px] font-semibold">
            <Link href="/features/voice" className="rounded-full bg-white px-4 py-2 ring-1 ring-[#d6e6fd] hover:text-[#0066f5]">Voice &amp; text →</Link>
            <Link href="/features/label-scan" className="rounded-full bg-white px-4 py-2 ring-1 ring-[#d6e6fd] hover:text-[#0066f5]">Label &amp; barcode →</Link>
            <Link href="/features/restaurants" className="rounded-full bg-white px-4 py-2 ring-1 ring-[#d6e6fd] hover:text-[#0066f5]">Restaurants →</Link>
          </div>
        </Container>
      </section>
      <section className="py-16">
        <Container className="max-w-3xl text-center">
          <p className="text-[15px] leading-relaxed text-[#4a5878]">
            Point &amp; Eat estimates calories and nutrients from photos. Results can be wrong. Check labels when accuracy matters. Point &amp; Eat is not medical advice and does not diagnose, treat or prevent any condition. Do not use it to check for allergens or to calculate insulin or other medication doses.
          </p>
        </Container>
      </section>
      <Faq items={FAQ} />
      <CtaBand title="See it on your own plate." body={`${PRICING.freeScans} free scans to start. No payment needed.`} />
    </>
  );
}
