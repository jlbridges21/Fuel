import { ToolPage } from "@/components/site/tool-page";
import { ProteinCalculator } from "@/components/site/tools";
import { pageMeta } from "@/lib/site/seo";

export const metadata = pageMeta({
  title: "Protein calculator: how much protein do you need a day?",
  description: "Free protein calculator. Get a daily protein range in grams for your body weight and goal, from general health to building muscle, plus a per-meal target.",
  path: "/tools/protein-calculator",
});

const BODY = `## How much protein do you need?

For most healthy adults, the Recommended Dietary Allowance (RDA) is **0.8 grams of protein per kilogram of body weight** a day. That's a baseline to meet basic needs, not necessarily an ideal for everyone.

People who exercise regularly often eat more. Sports-nutrition guidance commonly cites higher ranges, and this calculator uses them:

| Goal | Range used (g per kg per day) |
| --- | --- |
| General health | 0.8–1.0 |
| Active / endurance training | 1.2–1.6 |
| Building muscle | 1.6–2.2 |
| Losing fat while keeping muscle | 1.8–2.2 |

## A worked example

Someone who weighs 180 lb is about 82 kg (180 ÷ 2.2). If they lift weights to build muscle, their range is 82 × 1.6 = **131 g** to 82 × 2.2 = **180 g** a day. Spread over four meals and snacks, that's about 33 to 45 g each.

## Why spread it out?

Most people find it easier to reach a protein goal with a solid serving at each meal than with one very large meal. It also tends to help with fullness through the day. Read more in [does protein timing matter](/blog/protein-timing).

## Hitting your number

Numbers are the easy part. These guides help with the food:

- [How to hit your protein goal](/blog/how-to-hit-your-protein-goal)
- [High-protein breakfast ideas](/blog/high-protein-breakfast-ideas)
- [Protein in common foods](/blog/protein-in-common-foods)
- [Vegetarian protein sources](/blog/vegetarian-protein-sources)

## Who should check first

If you have kidney disease or another medical condition, are pregnant or breastfeeding, or take medication, talk to a doctor or registered dietitian before raising your protein intake.`;

const FAQ = [
  { q: "Should I use my current weight or goal weight?", a: "For most people, current weight is fine. If you carry a lot of extra weight, some people use their goal weight or a middle value so the range isn't inflated. A dietitian can help you choose." },
  { q: "Is more protein always better?", a: "No. Beyond the ranges above, extra protein mostly just adds calories. And some medical conditions call for less, not more." },
  { q: "Can I get enough protein without meat?", a: "Yes. Eggs, dairy, tofu, tempeh, beans, lentils and edamame all help. See our vegetarian protein guide." },
  { q: "Does Point & Eat track protein?", a: "Yes. It estimates protein for each food in a photo, reads it from labels, and shows how much is left for the day." },
];

export default function Page() {
  return (
    <ToolPage
      path="/tools/protein-calculator"
      name="Protein calculator"
      title="Protein calculator"
      lead="Get a daily protein range in grams for your body weight and goal, and a per-meal target to make it practical."
      tool={<ProteinCalculator />}
      body={BODY}
      faq={FAQ}
      posts={["how-much-protein-do-you-need", "how-to-hit-your-protein-goal", "high-protein-snacks"]}
      cta={{ title: "Know your protein number? See it every meal.", body: "Point & Eat estimates protein from a photo and shows what's left for the day." }}
    />
  );
}
