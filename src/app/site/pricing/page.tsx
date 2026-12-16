import Link from "next/link";
import { BrandMark } from "@/components/home/brand-header";
import { PhoneTrio } from "@/components/site/phone";
import { SCREEN } from "@/lib/site/app-media";
import { Btn, Check, Container, CtaBand, Faq, JsonLd, PageHero } from "@/components/site/ui";
import { LAUNCH, PRICING, SIGNUP_URL } from "@/lib/site/config";
import { appLd, faqLd, pageMeta } from "@/lib/site/seo";

export const metadata = pageMeta({
  title: "Pricing",
  description: `Start with ${PRICING.freeScans} free scans, no payment needed. Then ${PRICING.annual.price} a year or ${PRICING.monthly.price} a month. Cancel anytime in your Apple account.`,
  path: "/pricing",
  image: "/og/pricing.png",
});

const INCLUDED = ["Unlimited meal logging", "Photo, label and barcode scans", "Voice and text logging", "Restaurant nutrition from 50+ chains", "Personal calorie and macro targets", "Trends, weight progress and the coach", "Export your data anytime"];

const FAQ = [
  { q: "What counts as a scan?", a: "One meal is one scan, however many photos or label shots you add to it." },
  { q: "Do I need a card for the free scans?", a: "No. The free scans need no payment method. When they're used up, choose a plan to keep scanning." },
  { q: "How do I cancel?", a: "Subscriptions are managed by Apple. Turn off auto-renewal in your Apple account settings at least 24 hours before the period ends. You keep access until the end of the period you paid for." },
  { q: "How do refunds work?", a: "Refunds for App Store purchases are handled by Apple under its policies, at reportaproblem.apple.com. We can't issue them ourselves, but we're happy to help." },
  { q: "Is there a daily limit?", a: "To keep the service fast and fair, everyone has a daily scan limit that resets each day. It's well above what a normal day of meals needs." },
  { q: "How does the referral reward work?", a: `Share your code. Your friend gets ${PRICING.referral.friendAnnual} (or ${PRICING.referral.friendMonthly} on monthly) and ${PRICING.referralScans} extra free scans. You get a ${PRICING.referral.referrerCredit} credit toward your next annual renewal once their payment clears Apple's refund window. ${PRICING.referral.creditsForFreeYear} credits cover a full year.` },
];

export default function PricingPage() {
  return (
    <>
      <JsonLd data={[appLd, faqLd(FAQ)]} />
      <PageHero eyebrow="Pricing" title="Simple pricing. Start free." lead={`Try ${PRICING.freeScans} scans free, no payment needed. Then pick the plan that suits you.`} />
      <section className="pb-16 pt-2 sm:pb-24">
        <Container className="max-w-5xl">
          {LAUNCH.status === "beta" && (
            <p className="mx-auto mb-8 max-w-2xl rounded-2xl bg-[#eef4fe] px-5 py-3 text-center text-[15px] text-[#0b2c96]">
              Point &amp; Eat is in early access. These prices apply when the iPhone app launches on the App Store.
            </p>
          )}
          <div className="grid gap-6 md:grid-cols-3">
            <Plan name="Free trial" price={`${PRICING.freeScans}`} unit="scans" note="No payment needed" items={["Every feature included", "One meal = one scan", `+${PRICING.referralScans} scans with a friend's code`]} />
            <Plan name="Annual" price={PRICING.annual.price} unit="/ year" note={`About ${PRICING.annual.perMonth} a month · best value`} highlight items={["Everything in Point & Eat", "Billed once a year", "Referral credits apply here"]} />
            <Plan name="Monthly" price={PRICING.monthly.price} unit="/ month" note="Billed monthly" items={["Everything in Point & Eat", "Cancel anytime", "Switch to annual whenever you like"]} />
          </div>
          <div className="mt-16 overflow-hidden rounded-[32px] bg-[linear-gradient(180deg,#ffffff,#eef4fe)] px-4 pb-10 pt-10 ring-1 ring-[#d6e6fd]">
            <h2 className="font-display text-center text-2xl font-bold sm:text-3xl">The whole app, in every plan.</h2>
            <PhoneTrio phones={[SCREEN.result, SCREEN.home, SCREEN.progress]} className="mt-10" />
          </div>
          <div className="mt-6 rounded-[28px] border border-[#e2e8f2] p-8">
            <h2 className="font-display text-2xl font-bold">Every plan includes</h2>
            <ul className="mt-5 grid gap-3 sm:grid-cols-2">
              {INCLUDED.map((i) => (
                <li key={i} className="flex gap-3 text-[16px]">
                  <Check /> {i}
                </li>
              ))}
            </ul>
          </div>
          <div className="brand-gradient relative mt-6 overflow-hidden rounded-[28px] p-8 text-white">
            <h2 className="font-display text-2xl font-bold">Share it, save on it</h2>
            <p className="mt-3 max-w-3xl text-[16px] leading-relaxed text-white/85">
              Your friend gets {PRICING.referral.friendAnnual} (or {PRICING.referral.friendMonthly} on monthly) plus {PRICING.referralScans} extra free scans. You get a {PRICING.referral.referrerCredit} credit toward your next annual renewal for each friend who subscribes. {PRICING.referral.creditsForFreeYear} credits cover a whole year. Credits are earned after your friend&apos;s payment clears Apple&apos;s refund window.
            </p>
            <Link href="/subscription-terms" className="mt-4 inline-block text-[15px] font-semibold underline underline-offset-4">
              Referral program terms
            </Link>
          </div>
          <p className="mt-8 text-[14px] leading-relaxed text-[#4a5878]">
            Prices in U.S. dollars, plus any applicable tax. Payment is charged to your Apple Account when you confirm the purchase. Subscriptions renew automatically at the same price and length unless auto-renewal is turned off at least 24 hours before the end of the current period. Manage or cancel in your Apple Account settings. Deleting the app or your account does not cancel a subscription. See our <Link href="/terms" className="text-[#0066f5] underline">Terms of Service</Link>,{" "}
            <Link href="/subscription-terms" className="text-[#0066f5] underline">
              Subscription and Referral Program Terms
            </Link>{" "}
            and <Link href="/privacy" className="text-[#0066f5] underline">Privacy Policy</Link>.
          </p>
        </Container>
      </section>
      <Faq items={FAQ} title="Pricing questions" />
      <CtaBand title="Start with free scans." body="No payment needed. See if it fits your day." />
    </>
  );
}

function Plan({ name, price, unit, note, items, highlight }: { name: string; price: string; unit: string; note: string; items: string[]; highlight?: boolean }) {
  return (
    <div className={highlight ? "relative rounded-[28px] bg-[#0a1b4d] p-8 text-white shadow-[0_30px_60px_-30px_rgb(10_27_77/0.7)]" : "rounded-[28px] border border-[#e2e8f2] bg-white p-8"}>
      {highlight && <span className="brand-gradient absolute -top-3 left-8 rounded-full px-3 py-1 text-xs font-bold text-white">Best value</span>}
      <div className="flex items-center gap-2">
        <BrandMark className={highlight ? "h-6 w-6 text-[#0a9bff]" : "h-6 w-6 text-[#0066f5]"} />
        <h2 className="text-lg font-bold">{name}</h2>
      </div>
      <p className="mt-5 flex items-baseline gap-1.5">
        <span className="font-display text-5xl font-extrabold">{price}</span>
        <span className={highlight ? "text-white/70" : "text-[#4a5878]"}>{unit}</span>
      </p>
      <p className={highlight ? "mt-1 text-sm text-white/70" : "mt-1 text-sm text-[#4a5878]"}>{note}</p>
      <ul className="mt-6 space-y-2.5">
        {items.map((i) => (
          <li key={i} className="flex gap-2.5 text-[15px]">
            <span className={highlight ? "text-[#0a9bff]" : "text-[#0066f5]"}>✓</span> {i}
          </li>
        ))}
      </ul>
      <Btn href={`${SIGNUP_URL.replace("medium=site", "medium=pricing")}`} variant={highlight ? "white" : "secondary"} className="mt-8 w-full">
        {name === "Free trial" ? "Start free" : `Choose ${name.toLowerCase()}`}
      </Btn>
    </div>
  );
}
