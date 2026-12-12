import Image from "next/image";
import { Btn, Check, Container, Eyebrow, H1, Lead } from "@/components/site/ui";
import { APP_URL, COMPANY, LAUNCH, PRICING } from "@/lib/site/config";
import { pageMeta } from "@/lib/site/seo";

export const metadata = pageMeta({
  title: LAUNCH.status === "live" ? "Download Point & Eat for iPhone" : "Get early access",
  description: LAUNCH.status === "live" ? "Download Point & Eat on the App Store and start with free scans." : "Point & Eat is in early access. Request an invite, or sign in if you already have an account.",
  path: "/download",
  image: "/og/download.png",
});

export default function DownloadPage() {
  const live = LAUNCH.status === "live" && LAUNCH.appStoreUrl;
  const mail = `mailto:${COMPANY.supportEmail}?subject=${encodeURIComponent("Point & Eat early access")}&body=${encodeURIComponent("Hi! I'd like early access to Point & Eat.\n\nPhone (iPhone or Android): \n")}`;
  return (
    <section className="relative overflow-hidden bg-[linear-gradient(180deg,#eef4fe,#ffffff)]">
      <Container className="grid items-center gap-12 py-14 sm:py-20 lg:grid-cols-2">
        <div>
          <Eyebrow>{live ? "Download" : "Early access"}</Eyebrow>
          <H1 className="mt-3 text-[#0a1b4d]">{live ? "Get Point & Eat on your iPhone." : "Point & Eat is coming to the App Store."}</H1>
          <Lead className="mt-5">
            {live
              ? `Download it free and start with ${PRICING.freeScans} scans. No payment needed to start.`
              : "We're opening Point & Eat to a small group first. Ask for an invite and we'll let you know when your spot is ready."}
          </Lead>
          <div className="mt-8 flex flex-wrap gap-3">
            {live ? (
              <Btn href={LAUNCH.appStoreUrl!}>Download on the App Store</Btn>
            ) : (
              <>
                <Btn href={mail}>Request early access</Btn>
                <Btn href={`${APP_URL}/login`} variant="secondary">
                  I have an invite: sign in
                </Btn>
              </>
            )}
          </div>
          <ul className="mt-8 space-y-3 text-[16px]">
            <li className="flex gap-3">
              <Check /> {PRICING.freeScans} free scans to start
            </li>
            <li className="flex gap-3">
              <Check /> Works on iPhone, and in your phone&apos;s browser today
            </li>
            <li className="flex gap-3">
              <Check /> For adults 18 and older
            </li>
          </ul>
        </div>
        <div className="relative mx-auto aspect-[4/5] w-full max-w-md overflow-hidden rounded-[36px] shadow-2xl shadow-[#0a1b4d]/20">
          <Image src="/brand/photos/site/homescreen.jpg" alt="A phone showing the Point & Eat icon on its home screen" fill priority sizes="(max-width: 1024px) 100vw, 450px" className="object-cover" />
        </div>
      </Container>
    </section>
  );
}
