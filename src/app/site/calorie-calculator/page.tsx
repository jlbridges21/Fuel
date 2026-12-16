import Link from "next/link";
import { CalorieCalculator } from "@/components/site/calorie-calculator";
import { Container, CtaBand, Faq, JsonLd, PageHero } from "@/components/site/ui";
import { faqLd, pageMeta } from "@/lib/site/seo";

export const metadata = pageMeta({
  title: "Calorie Calculator: How Many Calories Should I Eat a Day? (Free)",
  description: "Free calorie calculator: get your daily calories plus protein, carbs and fat in 10 seconds, to lose weight, maintain or build muscle. No signup needed.",
  path: "/calorie-calculator",
});

const FAQ = [
  { q: "How many calories should I eat a day?", a: "It depends on your age, sex, height, weight, activity and goal. The Dietary Guidelines for Americans estimate roughly 1,600 to 2,400 calories a day for adult women and 2,000 to 3,000 for adult men, but individual needs vary widely, which is why the calculator estimates yours from your own details. To lose weight, eat a moderate amount below your maintenance number; to build muscle, a little above it." },
  { q: "How many calories should I eat to lose weight?", a: "Start from your maintenance calories (TDEE) and subtract a moderate amount, often around 300 to 500 calories a day, for a steady pace. Pick 'Lose weight' in the calculator to see an estimate, or use the calorie deficit calculator to see roughly how long reaching a goal weight might take." },
  { q: "How is my calorie target calculated?", a: "We estimate your resting energy with the Mifflin–St Jeor equation, multiply it by an activity factor to get maintenance calories (TDEE), then adjust for your goal: a moderate deficit to lose weight, none to maintain, a small surplus to build muscle." },
  { q: "How accurate is a calorie calculator?", a: "It's a starting estimate. Real needs vary between people. Track for two or three weeks, watch your weight trend, and adjust by small amounts." },
  { q: "Why is there a minimum calorie level?", a: "Very low intakes are hard to sustain and may not be safe for everyone. The calculator won't suggest less than about 1,200 calories for women or 1,500 for men; going lower should be supervised by a professional." },
  { q: "How much protein do I need?", a: "The calculator uses about 1.4 to 1.8 grams per kilogram of body weight depending on your goal, capped as a share of calories. See our protein guide for more." },
];

export default function CalculatorPage() {
  return (
    <>
      <JsonLd data={faqLd(FAQ)} />
      <PageHero eyebrow="Free calorie & macro calculator" title="How many calories should you eat a day?" lead="Enter your age, height, weight and activity to estimate your daily calories, and how much protein, carbs and fat fit your goal. It takes ten seconds, runs in your browser and needs no signup." />
      <section className="py-10 sm:py-16">
        <Container className="max-w-5xl">
          <CalorieCalculator />
          <div className="prose-site mx-auto mt-16 max-w-3xl">
            <h2>What the numbers mean</h2>
            <p>
              <strong>BMR</strong> is roughly what your body uses at rest. <strong>TDEE</strong> adds your daily activity, and is about what you&apos;d eat to stay the same weight. Your target starts from TDEE and adjusts for your goal.
            </p>
            <p>
              Macros split those calories into protein, carbohydrates and fat. Protein and carbs have about 4 calories per gram, fat about 9. New to this? Start with <Link href="/blog/what-are-macros">what macros are</Link> and <Link href="/blog/calorie-counting-for-beginners">calorie counting for beginners</Link>.
            </p>
            <p>
              Want to go deeper? See <Link href="/blog/how-many-calories-to-lose-weight">how many calories to eat to lose weight</Link>, <Link href="/blog/how-many-calories-to-build-muscle">how many calories to build muscle</Link> and <Link href="/blog/what-is-tdee">what TDEE means</Link>, or try the <Link href="/tools/calorie-deficit-calculator">calorie deficit calculator</Link>, <Link href="/tools/tdee-calculator">TDEE calculator</Link> and <Link href="/tools/protein-calculator">protein calculator</Link>.
            </p>
            <p>Point &amp; Eat uses the same formula to set your targets in the app, then helps you hit them by estimating your meals from a photo.</p>
          </div>
        </Container>
      </section>
      <Faq items={FAQ} />
      <CtaBand title="Now hit your target without the math." body="Snap your meals and Point & Eat keeps the running total." />
    </>
  );
}
