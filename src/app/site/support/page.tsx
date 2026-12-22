import Link from "next/link";
import { Container, PageHero } from "@/components/site/ui";
import { APP_URL, COMPANY } from "@/lib/site/config";
import { pageMeta } from "@/lib/site/seo";

export const metadata = pageMeta({
  title: "Support",
  description: "Get help with Point & Eat: contact us, manage or cancel your subscription, request a refund through Apple, and export or delete your data.",
  path: "/support",
  image: "/og/support.png",
});

const CARDS = [
  {
    title: "Contact us",
    body: (
      <>
        Email{" "}
        <a href={`mailto:${COMPANY.supportEmail}`} className="font-semibold text-[#0066f5]">
          {COMPANY.supportEmail}
        </a>{" "}
        with your question and the email you sign in with. We read every message. In the app, Profile → Send feedback reaches the same team.
      </>
    ),
  },
  {
    title: "Manage or cancel your subscription",
    body: <>Subscriptions are billed and managed by Apple. On your iPhone open Settings → your name → Subscriptions → Point &amp; Eat, then turn off auto-renewal at least 24 hours before the period ends. Deleting the app or your account does not cancel a subscription.</>,
  },
  {
    title: "Refunds",
    body: (
      <>
        Apple handles refunds for App Store purchases. Request one at{" "}
        <a href="https://reportaproblem.apple.com" className="font-semibold text-[#0066f5]" target="_blank" rel="noopener noreferrer">
          reportaproblem.apple.com
        </a>
        . We can&apos;t issue Apple refunds ourselves, but write to us and we&apos;ll help where we can.
      </>
    ),
  },
  {
    title: "Export or delete your data",
    body: (
      <>
        In the app, go to Profile → Privacy &amp; data to export your log or delete your account. Can&apos;t get into the app? Use our <Link href="/delete-my-data" className="font-semibold text-[#0066f5]">Delete my data</Link> page.
      </>
    ),
  },
  {
    title: "Sign-in trouble",
    body: (
      <>
        Reset your password from the{" "}
        <a href={`${APP_URL}/forgot-password`} className="font-semibold text-[#0066f5]">
          sign-in page
        </a>
        . If the email doesn&apos;t arrive, check your spam folder, then write to us.
      </>
    ),
  },
  {
    title: "An estimate looks wrong",
    body: <>Tap the item to change the food or portion, or add what the camera missed. For packaged food, scan the label. Estimates can be wrong; see our <Link href="/disclaimer" className="font-semibold text-[#0066f5]">health disclaimer</Link>.</>,
  },
];

export default function SupportPage() {
  return (
    <>
      <PageHero eyebrow="Support" title="How can we help?" lead="Answers to the common questions, and a real person when you need one." />
      <section className="py-12 sm:py-20">
        <Container className="grid gap-5 md:grid-cols-2">
          {CARDS.map((c) => (
            <div key={c.title} className="rounded-[24px] border border-[#e2e8f2] p-7">
              <h2 className="text-lg font-bold">{c.title}</h2>
              <p className="mt-2 text-[16px] leading-relaxed text-[#4a5878]">{c.body}</p>
            </div>
          ))}
        </Container>
        <Container className="mt-10 text-center text-[15px] text-[#4a5878]">
          More answers in the <Link href="/faq" className="font-semibold text-[#0066f5]">FAQ</Link>. {COMPANY.legalName}{COMPANY.address ? `, ${COMPANY.address}` : ""}.
        </Container>
      </section>
    </>
  );
}
