import Link from "next/link";
import { Container, CtaBand, JsonLd, PageHero } from "@/components/site/ui";
import { COMPANY, PRICING } from "@/lib/site/config";
import { faqLd, pageMeta } from "@/lib/site/seo";

export const metadata = pageMeta({
  title: "Frequently asked questions",
  description: "How Point & Eat estimates calories from photos, how accurate estimates are, what happens to your photos and data, pricing, and how to cancel.",
  path: "/faq",
  image: "/og/support.png",
});

const GROUPS: Array<{ title: string; items: Array<{ q: string; a: string }> }> = [
  {
    title: "Using Point & Eat",
    items: [
      { q: "How does photo logging work?", a: "Take a photo of your meal. Point & Eat identifies the foods, estimates each portion and calculates calories, protein, carbs and fat. You review the result, adjust anything, and log it." },
      { q: "What else can I log with?", a: "Nutrition labels, barcodes, voice, typed descriptions, restaurant menus from 50+ US chains, recipes imported from a web page, and one-tap repeats of meals you eat often." },
      { q: "Can I set my own calorie and macro targets?", a: "Yes. Point & Eat suggests targets from your details and goal, and you can change them or enter your own at any time." },
      { q: "Does it connect to Apple Health or Garmin?", a: "Yes. Connect your activity so the day's target can account for workouts you did." },
    ],
  },
  {
    title: "Goals",
    items: [
      { q: "Can I use Point & Eat to lose weight?", a: "Yes. Choose a weight loss goal and Point & Eat suggests a moderate calorie deficit, then estimates your meals against it. It's a tracking tool, not a diet program, and results depend on many things. See our weight loss page and guides." },
      { q: "Is it good for building muscle or bulking?", a: "Yes. Pick a muscle-building goal for a modest calorie surplus with a higher protein target. Protein is shown for every meal along with what's left for the day." },
      { q: "Does it work for runners and endurance athletes?", a: "Yes. Connect Apple Health or Garmin and the day's target can account for your training. Carbohydrates are shown for every meal, which matters most on long and hard days." },
      { q: "I'm not trying to change my weight. Is it still useful?", a: "Many people use it simply to understand what's in their food. Set a maintenance target or ignore targets altogether." },
    ],
  },
  {
    title: "Accuracy",
    items: [
      { q: "How accurate are the estimates?", a: "They're estimates and can be wrong, sometimes by a lot. Portions, hidden oils and sauces, cooking methods and lighting can't always be judged from a photo. Edit anything that looks off, and scan the nutrition label when accuracy matters." },
      { q: "Is Point & Eat medical advice?", a: "No. Point & Eat is for general information and personal tracking. It does not diagnose, treat or prevent any condition. Talk to a doctor or registered dietitian about your diet." },
      { q: "Can I use it to check for allergens or dose insulin?", a: "No. Do not use Point & Eat to check food for allergens or to calculate insulin or any other medication dose." },
    ],
  },
  {
    title: "Privacy and data",
    items: [
      { q: "What happens to my meal photos?", a: "Photos are used to estimate your meal and are deleted automatically after 90 days. The meal and its nutrition stay in your log. You can also delete a meal yourself at any time. Our Privacy Policy explains who processes photos." },
      { q: "Do you sell my data or show ads?", a: "No. We don't sell your personal information, and there are no ads in Point & Eat." },
      { q: "Can I export or delete my data?", a: "Yes. Export your log as a spreadsheet and delete your account from Settings, or ask us at the address on our Delete my data page." },
    ],
  },
  {
    title: "Plans and billing",
    items: [
      { q: "Is there a free trial?", a: `Yes: ${PRICING.freeScans} free scans, with no payment needed. One meal counts as one scan, however many photos you add.` },
      { q: "How much does it cost?", a: `${PRICING.annual.price} a year or ${PRICING.monthly.price} a month, in U.S. dollars plus any applicable tax.` },
      { q: "How do I cancel or get a refund?", a: "Subscriptions are managed in your Apple Account settings. Refunds are handled by Apple at reportaproblem.apple.com." },
      { q: "Who can use Point & Eat?", a: "Adults 18 and older." },
    ],
  },
];

export default function FaqPage() {
  const all = GROUPS.flatMap((g) => g.items);
  return (
    <>
      <JsonLd data={faqLd(all)} />
      <PageHero eyebrow="FAQ" title="Questions, answered." lead="The short answers to what people ask us most." />
      <section className="py-12 sm:py-20">
        <Container className="max-w-3xl space-y-12">
          {GROUPS.map((g) => (
            <div key={g.title}>
              <h2 className="font-display text-2xl font-bold">{g.title}</h2>
              <div className="mt-5 divide-y divide-[#e2e8f2] rounded-[24px] border border-[#e2e8f2]">
                {g.items.map((f) => (
                  <details key={f.q} className="group px-6 py-5">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[17px] font-semibold [&::-webkit-details-marker]:hidden">
                      {f.q}
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#eef4fe] text-[#0066f5] transition group-open:rotate-45" aria-hidden>
                        +
                      </span>
                    </summary>
                    <p className="mt-3 text-[16px] leading-relaxed text-[#4a5878]">{f.a}</p>
                  </details>
                ))}
              </div>
            </div>
          ))}
          <p className="text-center text-[15px] text-[#4a5878]">
            Still stuck? Visit <Link href="/support" className="font-semibold text-[#0066f5]">Support</Link> or email{" "}
            <a href={`mailto:${COMPANY.supportEmail}`} className="font-semibold text-[#0066f5]">
              {COMPANY.supportEmail}
            </a>
            .
          </p>
        </Container>
      </section>
      <CtaBand title="Ready when you are." />
    </>
  );
}
