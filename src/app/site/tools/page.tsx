import Link from "next/link";
import { Container, CtaBand, PageHero } from "@/components/site/ui";
import { pageMeta } from "@/lib/site/seo";
import { TOOLS } from "@/lib/site/tools";

export const metadata = pageMeta({
  title: "Free nutrition calculators: calories, TDEE, protein and deficit",
  description: "Free calculators for calories, macros, TDEE, protein and calorie deficits. Run in your browser, no sign-up. Built on the same formulas as the Point & Eat app.",
  path: "/tools",
});

export default function ToolsHub() {
  return (
    <>
      <PageHero eyebrow="Free tools" title="Know your numbers." lead="Calculators for calories, maintenance, protein and weight-loss pace. They run in your browser, and you don't need an account." />
      <section className="py-12 sm:py-20">
        <Container className="max-w-5xl">
          <div className="grid gap-5 sm:grid-cols-2">
            {TOOLS.map((t, i) => (
              <Link key={t.href} href={t.href} className="group relative overflow-hidden rounded-[28px] border border-[#e2e8f2] p-8 transition hover:-translate-y-0.5 hover:border-[#0066f5]/40 hover:shadow-[0_20px_40px_-30px_rgb(10_27_77/0.5)]">
                <span className="brand-gradient font-display flex h-11 w-11 items-center justify-center rounded-2xl text-lg font-bold text-white">{i + 1}</span>
                <h2 className="font-display mt-5 text-2xl font-bold group-hover:text-[#0066f5]">{t.name}</h2>
                <p className="mt-2 text-[16px] leading-relaxed text-[#4a5878]">{t.short}</p>
                <span className="mt-5 inline-block text-[15px] font-semibold text-[#0066f5]">Open calculator →</span>
              </Link>
            ))}
          </div>
          <p className="mx-auto mt-12 max-w-2xl text-center text-sm leading-relaxed text-[#4a5878]">Every calculator gives an estimate, not medical advice. Real needs vary. Talk to a doctor or registered dietitian before changing your diet, especially if you have a medical condition.</p>
        </Container>
      </section>
      <CtaBand title="Got your number? Now hit it." body="Point & Eat estimates every meal from a photo and keeps the running total." />
    </>
  );
}
