import Link from "next/link";
import { Btn, Container, PageHero } from "@/components/site/ui";
import { COMPANY } from "@/lib/site/config";
import { pageMeta } from "@/lib/site/seo";

export const metadata = pageMeta({
  title: "Delete my data",
  description: "How to delete your Point & Eat account and data, in the app or by email, and what happens to a subscription when you do.",
  path: "/delete-my-data",
  image: "/og/legal.png",
});

export default function DeleteMyDataPage() {
  const mail = `mailto:${COMPANY.privacyEmail}?subject=${encodeURIComponent("Delete my Point & Eat data")}&body=${encodeURIComponent("Please delete my Point & Eat account and data.\n\nThe email I sign in with: \n")}`;
  return (
    <>
      <PageHero eyebrow="Your data" title="Delete my data" lead="You can delete your account and everything in it at any time." />
      <section className="py-12 sm:py-20">
        <Container className="max-w-3xl space-y-6 text-[17px] leading-relaxed text-[#4a5878]">
          <div className="rounded-[24px] border border-[#e2e8f2] p-7">
            <h2 className="text-xl font-bold text-[#0a1b4d]">In the app (fastest)</h2>
            <ol className="mt-3 list-decimal space-y-1.5 pl-5">
              <li>Open Point &amp; Eat and go to Profile.</li>
              <li>Tap Account.</li>
              <li>Tap Delete account, then confirm with your password or Apple.</li>
            </ol>
            <p className="mt-3">Want a copy first? Export your data as a spreadsheet in Profile → Privacy &amp; data.</p>
          </div>
          <div className="rounded-[24px] border border-[#e2e8f2] p-7">
            <h2 className="text-xl font-bold text-[#0a1b4d]">By email</h2>
            <p className="mt-3">
              Can&apos;t get into the app? Email <a href={mail} className="font-semibold text-[#0066f5]">{COMPANY.privacyEmail}</a> from the address you sign in with. We may ask you to confirm it&apos;s you before deleting anything.
            </p>
            <Btn href={mail} className="mt-5">
              Email a deletion request
            </Btn>
          </div>
          <div className="rounded-[24px] bg-[#fff8e6] p-7 text-[#5c4400]">
            <h2 className="text-xl font-bold">Cancel your subscription separately</h2>
            <p className="mt-3">Deleting your account doesn&apos;t cancel an Apple subscription. Cancel it in your iPhone&apos;s Settings → your name → Subscriptions, so you aren&apos;t charged again.</p>
          </div>
          <p>
            What we delete, what we must keep for legal reasons, and how long it takes are explained in our <Link href="/privacy" className="font-semibold text-[#0066f5]">Privacy Policy</Link> and{" "}
            <Link href="/consumer-health-data-privacy" className="font-semibold text-[#0066f5]">
              Consumer Health Data Privacy Policy
            </Link>
            .
          </p>
        </Container>
      </section>
    </>
  );
}
