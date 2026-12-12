import { ToolPage } from "@/components/site/tool-page";
import { DeficitCalculator } from "@/components/site/tools";
import { pageMeta } from "@/lib/site/seo";

export const metadata = pageMeta({
  title: "Calorie deficit calculator: calories to lose weight",
  description: "Free calorie deficit calculator. See how many calories to eat to lose weight at a safe, steady pace, and roughly how long it might take to reach your goal weight.",
  path: "/tools/calorie-deficit-calculator",
});

const BODY = `## How the calorie deficit calculator works

1. **Maintenance.** It estimates your maintenance calories (TDEE) with the Mifflin–St Jeor equation and your activity level.
2. **Deficit.** It subtracts enough calories to match your chosen pace, using the rough rule that a pound of body weight is about 3,500 calories. One pound a week is about 500 calories a day.
3. **Guardrails.** It caps the pace at about 1% of your body weight per week, and won't suggest less than 1,200 calories a day for women or 1,500 for men.

## What pace should you choose?

Many guidelines describe losing about **0.5 to 2 pounds a week** as a reasonable pace, and often suggest around 0.5 to 1% of body weight a week. Slower is usually easier to sustain and helps preserve muscle, especially if you also keep protein up and keep strength training.

| Pace | Approximate daily deficit |
| --- | --- |
| 0.5 lb/week | ~250 calories |
| 1 lb/week | ~500 calories |
| 1.5 lb/week | ~750 calories |
| 2 lb/week | ~1,000 calories |

## Why the timeline is only rough

Weight loss is rarely a straight line. Water weight swings day to day, and as you lose weight your maintenance calories drop, so the same intake produces slower loss over time. Recalculate every 10 pounds or so, and judge progress by your [weekly trend, not the daily number](/blog/why-weight-fluctuates-daily).

## Making the deficit livable

- Keep protein high: see the [protein calculator](/tools/protein-calculator).
- Fill up on [high-volume, low-calorie foods](/blog/high-volume-low-calorie-foods).
- Watch for [hidden calories](/blog/hidden-calories) in oils, sauces and drinks.
- Expect [plateaus](/blog/weight-loss-plateau), and plan for them.

If counting calories makes you anxious, or food feels out of control, it's OK to step back and talk to a doctor or registered dietitian.`;

const FAQ = [
  { q: "How big should my calorie deficit be?", a: "A deficit of about 300 to 500 calories a day is a common starting point. Larger deficits can be harder to stick with and may cost more muscle." },
  { q: "Is 3,500 calories really a pound?", a: "It's a rough rule of thumb. Real-world loss is usually slower than the rule predicts over longer periods, because your body adapts." },
  { q: "Why won't the calculator go lower than 1,200 calories?", a: "Very low intakes are hard to get enough nutrients from and may not be safe for everyone. Going lower should be supervised by a professional." },
  { q: "Should I eat back exercise calories?", a: "The activity level you choose already includes typical exercise. If you do much more than usual on a given day, eating a bit more is reasonable." },
];

export default function Page() {
  return (
    <ToolPage
      path="/tools/calorie-deficit-calculator"
      name="Calorie deficit calculator"
      title="Calorie deficit calculator"
      lead="See how many calories to eat to lose weight at a steady pace, and a rough timeline to your goal weight."
      tool={<DeficitCalculator />}
      body={BODY}
      faq={FAQ}
      posts={["calorie-deficit-explained", "how-many-calories-to-lose-weight", "how-fast-can-you-lose-weight"]}
      cta={{ title: "Your deficit, tracked in seconds.", body: "Snap your meals and Point & Eat keeps the running total against your target." }}
    />
  );
}
