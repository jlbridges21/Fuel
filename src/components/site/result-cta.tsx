import { APP_URL, PRICING } from "@/lib/site/config";

/** Signup link with attribution, so calculator signups can be told apart in analytics. */
export function signupHref(campaign: string) {
  return `${APP_URL}/signup?utm_source=pointandeat.com&utm_medium=calculator&utm_campaign=${encodeURIComponent(campaign)}`;
}

/**
 * The call to action inside a calculator's result panel: the moment someone has
 * just seen their number is the moment they are most likely to start tracking it.
 */
export function ResultCta({ headline, campaign }: { headline: string; campaign: string }) {
  return (
    <div className="mt-6 rounded-2xl bg-white p-5 text-[#0a1b4d] shadow-[0_20px_40px_-30px_rgb(10_27_77/0.6)]">
      <p className="font-display text-lg font-bold leading-snug">{headline}</p>
      <p className="mt-1 text-[14px] leading-relaxed text-[#4a5878]">Snap your meals and Point &amp; Eat estimates the calories and macros, then keeps the running total. {PRICING.freeScans} free scans, no card needed.</p>
      <a href={signupHref(campaign)} className="mt-4 inline-flex h-11 items-center justify-center rounded-full bg-[#0066f5] px-6 text-[15px] font-semibold text-white transition hover:bg-[#0052c4]">
        Start free: track this target →
      </a>
    </div>
  );
}
