import type { Metadata } from "next";
import { PageBack } from "@/components/native/page-back";
import { NATIVE } from "@/lib/native/flag";
import Image from "next/image";
import Link from "next/link";

export const metadata: Metadata = { title: "Support" };

/**
 * Public support page (no sign-in needed). Strava's API Policy (§2.4, §9.3)
 * requires support contact details for athletes who connect; this is the
 * Support URL given to Strava.
 */
export default function SupportPage() {
  const support = process.env.NEXT_PUBLIC_SUPPORT_EMAIL || "support@pointandeat.com";
  return (
    <div className={NATIVE ? "pb-safe min-h-dvh bg-bg" : "pt-safe pb-safe min-h-dvh bg-bg px-5"}>
      <PageBack title="Support" />
      <article className={NATIVE ? "mx-auto max-w-2xl space-y-6 px-5 pb-10 text-[15px] leading-relaxed" : "mx-auto max-w-2xl space-y-6 py-10 text-[15px] leading-relaxed"}>
        <header className="space-y-3">
          {!NATIVE && (
            <>
              <Link href="/" className="inline-flex items-center gap-2 font-extrabold">
                <Image src="/icons/mark.svg" alt="" width={28} height={28} /> Point & Eat
              </Link>
              <h1 className="font-display text-3xl font-extrabold">Support</h1>
            </>
          )}
          <p>Point & Eat is a nutrition and calorie tracking app. We&apos;re happy to help with your account, logging, goals or connected services.</p>
        </header>

        <Section title="Contact us">
          {support ? (
            <p>
              Email{" "}
              <a href={`mailto:${support}`} className="font-semibold text-primary underline">
                {support}
              </a>
              .
            </p>
          ) : (
            <p>Contact the Point & Eat team through the person who invited you to Point & Eat.</p>
          )}
        </Section>

        <Section title="Strava">
          <ul className="list-disc space-y-1 pl-5">
            <li>
              <b>Connect:</b> in Point & Eat, open Profile → Integrations &amp; activity → Strava and tap Connect with Strava. You approve access on Strava&apos;s own page.
            </li>
            <li>
              <b>Sync:</b> new workouts arrive automatically. You can also tap Sync now on the same page.
            </li>
            <li>
              <b>Disconnect:</b> tap Disconnect Strava on that page, or revoke Point & Eat in your Strava settings. Point & Eat then deletes all of your Strava data right away.
            </li>
            <li>
              <b>How long data is kept:</b> Strava workouts are kept in Point & Eat for at most 7 days, then deleted automatically. They are shown only to you and are never sent to AI features or
              anyone else.
            </li>
          </ul>
        </Section>

        <Section title="Your data">
          <ul className="list-disc space-y-1 pl-5">
            <li>Download your data in Profile → Privacy.</li>
            <li>Delete your account, and everything in it, in Profile → Account.</li>
            <li>
              Read the{" "}
              <Link href="/privacy" className="font-semibold text-primary underline">
                privacy policy
              </Link>
              .
            </li>
          </ul>
        </Section>
      </article>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="text-lg font-bold">{title}</h2>
      {children}
    </section>
  );
}
