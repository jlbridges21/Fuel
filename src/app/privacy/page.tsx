import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";

export const metadata: Metadata = { title: "Privacy policy" };

/**
 * Public privacy policy (no sign-in needed). Plain-language draft written from
 * how the code actually handles data; have it reviewed before the public launch.
 * Strava's API Policy (§2.1, §7.2, §7.3) requires disclosing the data collected,
 * how to withdraw consent and how to request deletion, linked prominently.
 */
const UPDATED = "December 8, 2026";

export default function PrivacyPolicyPage() {
  const support = process.env.NEXT_PUBLIC_SUPPORT_EMAIL || "support@pointandeat.com";
  return (
    <div className="pt-safe pb-safe min-h-dvh bg-bg px-5">
      <article className="mx-auto max-w-2xl space-y-6 py-10 text-[15px] leading-relaxed">
        <header className="space-y-3">
          <Link href="/" className="inline-flex items-center gap-2 font-extrabold">
            <Image src="/icons/mark.svg" alt="" width={28} height={28} /> Point & Eat
          </Link>
          <h1 className="font-display text-3xl font-extrabold">Privacy policy</h1>
          <p className="text-sm text-fg-muted">Last updated {UPDATED}</p>
          <p>
            Point & Eat is a nutrition and calorie tracking app. This policy explains what Point & Eat collects, why, who processes it, how long it is kept, and how you can download or delete it. Point & Eat
            never sells your data and never shows ads.
          </p>
        </header>

        <Section title="What Point & Eat collects">
          <ul className="list-disc space-y-1 pl-5">
            <li>Account details: your name, email address and sign-in information.</li>
            <li>Your profile and goals: date of birth, sex, height, weight, activity level, goal weight and nutrition targets.</li>
            <li>What you log: meals, ingredients and nutrition, water, weigh-ins, body measurements, progress photos, workouts and notes.</li>
            <li>Meal photos, voice recordings and descriptions you choose to analyze, and workout screenshots you upload.</li>
            <li>Activity from services you connect: Garmin, Apple Health (through an iPhone Shortcut) and Strava. Details are below.</li>
            <li>Settings such as notification preferences and food-memory notes, plus basic technical logs used to keep the service running.</li>
          </ul>
        </Section>

        <Section title="How Point & Eat uses it">
          <ul className="list-disc space-y-1 pl-5">
            <li>To show your log, totals, trends, Health Score and targets, and to adjust daily targets for your activity.</li>
            <li>To estimate nutrition from photos, labels, text and voice, and to answer questions in Coach.</li>
            <li>To send reminders you turn on.</li>
          </ul>
          <p>Your data is only shown to you. Administrators can see account details and usage totals to run the service, not the contents of your log.</p>
        </Section>

        <Section title="AI processing">
          <p>
            When you use an AI feature, the photo, label, description, voice recording or question, plus the relevant parts of your log and goals, is sent to an AI provider (Anthropic or
            OpenAI) to produce the result. These providers process it to answer the request. Workout screenshots are analyzed and then discarded; they are not stored. You can turn off
            food-memory personalization and learning from your corrections in Profile → Food memory.
          </p>
        </Section>

        <Section title="Strava">
          <p>If you connect Strava, Point & Eat reads your activities&apos; type, start time, duration, distance, calories, device name and whether the activity is private. Point & Eat never reads titles, photos, routes, or other athletes&apos; data.</p>
          <ul className="list-disc space-y-1 pl-5">
            <li>Strava data is used only to show your workouts to you and to adjust your daily calorie targets.</li>
            <li>Strava data, and anything calculated from it, is never sent to an AI provider or any other third party, and is not used for analytics.</li>
            <li>Strava workouts are kept in Point & Eat for at most 7 days, then deleted automatically.</li>
            <li>Deleting an activity in Strava removes it from Point & Eat.</li>
            <li>
              To withdraw consent, disconnect in Point & Eat (Profile → Integrations &amp; activity → Strava → Disconnect) or revoke Point & Eat in Strava&apos;s settings. Point & Eat then deletes all of your
              Strava data right away.
            </li>
          </ul>
        </Section>

        <Section title="Garmin and Apple Health">
          <p>
            Point & Eat imports daily activity and workouts from the services you connect, only to show them to you and adjust your targets. You can disconnect at any time in Profile → Integrations
            &amp; activity, which stops further imports.
          </p>
        </Section>

        <Section title="Who processes your data">
          <ul className="list-disc space-y-1 pl-5">
            <li>Supabase stores the database and photos.</li>
            <li>Vercel hosts the app.</li>
            <li>Anthropic and OpenAI process AI requests, as described above.</li>
            <li>USDA FoodData Central and Open Food Facts are searched for food and barcode lookups. Only the search text or barcode is sent.</li>
            <li>Your browser&apos;s push service delivers notifications you turn on.</li>
          </ul>
        </Section>

        <Section title="How long data is kept">
          <ul className="list-disc space-y-1 pl-5">
            <li>Your log and settings are kept until you delete them or your account.</li>
            <li>Meal photos are deleted after 90 days. Photos of deleted meals are removed within 7 days.</li>
            <li>Strava data is kept for at most 7 days.</li>
          </ul>
        </Section>

        <Section title="Your choices and rights">
          <ul className="list-disc space-y-1 pl-5">
            <li>Download your data as CSV in Profile → Privacy.</li>
            <li>Edit or delete any entry at any time.</li>
            <li>Delete your account in Profile → Account. This permanently erases your data and disconnects every connected service.</li>
            <li>You can also ask for access, correction or deletion by contacting us. Depending on where you live (for example the EU or UK), you have rights under laws such as the GDPR.</li>
          </ul>
        </Section>

        <Section title="Security">
          <p>Data is encrypted in transit. Each person&apos;s data is isolated in the database, and connected-service tokens are stored encrypted.</p>
        </Section>

        <Section title="Contact">
          {support ? (
            <p>
              Questions, data requests or support:{" "}
              <a href={`mailto:${support}`} className="font-semibold text-primary underline">
                {support}
              </a>
              .
            </p>
          ) : (
            <p>Questions, data requests or support: contact the Point & Eat team through the person who invited you to Point & Eat.</p>
          )}
          <p>
            Help with Strava and other connections is on the{" "}
            <Link href="/support" className="font-semibold text-primary underline">
              support page
            </Link>
            .
          </p>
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
