import { Btn, Check, Container, Eyebrow, H1, Lead } from "@/components/site/ui";
import { EarlyAccessForm } from "@/components/site/early-access-form";
import { PhonePanel } from "@/components/site/phone";
import { RECORDING, SCREEN } from "@/lib/site/app-media";
import { APP_URL, LAUNCH, PRICING } from "@/lib/site/config";
import { pageMeta } from "@/lib/site/seo";

export const metadata = pageMeta({
  title: LAUNCH.status === "live" ? "Download Point & Eat for iPhone" : "Get early access",
  description: LAUNCH.status === "live" ? "Download Point & Eat on the App Store and start with free scans." : "Request early access to the Point & Eat iPhone app, or start your 50 free scans today in your phone's browser.",
  path: "/download",
  image: "/og/download.png",
});

export default function DownloadPage() {
  const live = LAUNCH.status === "live" && LAUNCH.appStoreUrl;
  return (
    <section className="relative overflow-hidden bg-[linear-gradient(180deg,#eef4fe,#ffffff)]">
      <Container className="grid items-start gap-x-12 gap-y-8 py-14 sm:py-20 lg:grid-cols-[1fr_1.05fr]">
        <div>
          <Eyebrow>{live ? "Download" : "Early access"}</Eyebrow>
          <H1 className="mt-3 text-[#0a1b4d] lg:text-[52px]">{live ? "Get Point & Eat on your iPhone." : "Start free today. The iPhone app is next."}</H1>
          <Lead className="mt-5">
            {live
              ? `Download it free and start with ${PRICING.freeScans} scans. No payment needed to start.`
              : `Point & Eat already works in your phone's browser: create a free account and get ${PRICING.freeScans} free scans now. Want the native iPhone app? Request early access and we'll let you know when it's ready.`}
          </Lead>
        </div>
        {live ? null : (
          <div className="lg:col-start-2 lg:row-span-2 lg:row-start-1">
            <EarlyAccessForm appUrl={APP_URL} />
          </div>
        )}
        <div>
          {live ? (
            <Btn href={LAUNCH.appStoreUrl!}>
              Download on the App Store
            </Btn>
          ) : (
            <div className="rounded-[24px] border border-[#d6e6fd] bg-white/70 p-5">
              <p className="font-semibold">Use it today, free.</p>
              <p className="mt-1 text-[15px] leading-relaxed text-[#4a5878]">Point &amp; Eat already works in your phone&apos;s browser. Create a free account, add it to your Home Screen, and get {PRICING.freeScans} free scans.</p>
              <div className="mt-4 flex flex-wrap gap-2">
                <Btn href={`${APP_URL}/signup`} className="h-11">
                  Start free now
                </Btn>
                <Btn href={`${APP_URL}/login`} variant="secondary" className="h-11">
                  Sign in
                </Btn>
              </div>
            </div>
          )}
          <ul className="mt-8 space-y-3 text-[16px]">
            <li className="flex gap-3">
              <Check /> {PRICING.freeScans} free scans to start, no payment needed
            </li>
            <li className="flex gap-3">
              <Check /> Photo, label, barcode, voice and restaurant logging
            </li>
            <li className="flex gap-3">
              <Check /> No ads, and we don&apos;t sell your data
            </li>
            <li className="flex gap-3">
              <Check /> For adults 18 and older
            </li>
          </ul>
          <PhonePanel phones={[RECORDING.snap, SCREEN.result]} className="mt-10" />
        </div>
      </Container>
    </section>
  );
}
