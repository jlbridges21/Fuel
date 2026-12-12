import { ToolPage } from "@/components/site/tool-page";
import { TdeeCalculator } from "@/components/site/tools";
import { pageMeta } from "@/lib/site/seo";

export const metadata = pageMeta({
  title: "TDEE calculator: how many calories do you burn a day?",
  description: "Free TDEE calculator. Estimate your total daily energy expenditure and BMR with the Mifflin–St Jeor equation, and see your maintenance calories at every activity level.",
  path: "/tools/tdee-calculator",
});

const BODY = `## What is TDEE?

TDEE stands for total daily energy expenditure: the calories your body uses in a full day. It's roughly the amount you'd eat to stay at the same weight, which is why it's also called your **maintenance calories**.

TDEE has four parts:

| Part | What it is | Rough share of TDEE |
| --- | --- | --- |
| BMR (basal metabolic rate) | Energy to keep you alive at rest: breathing, circulation, organs | The largest share for most people |
| NEAT | Everyday movement that isn't exercise: walking, chores, fidgeting | Varies a lot between people |
| Exercise | Planned workouts, runs, sports | Small for some, large for athletes |
| TEF (thermic effect of food) | Energy used to digest food | Roughly 10% |

## How this calculator works

1. It estimates your **BMR** with the Mifflin–St Jeor equation, one of the most widely used formulas for adults.
2. It multiplies BMR by an **activity factor**, from 1.2 for mostly sitting to 1.9 for a physical job plus hard training.
3. The result is your estimated **TDEE**.

For example, a 35-year-old woman who is 5'5" and 150 lb has a BMR of about 1,380 calories. At a "lightly active" factor of 1.375, her TDEE is about 1,890 calories a day.

## Using your TDEE

- **To lose weight**, eat a bit less than your TDEE. A deficit of about 300 to 500 calories a day is a common starting point. Try the [calorie deficit calculator](/tools/calorie-deficit-calculator).
- **To maintain**, eat around your TDEE.
- **To build muscle**, eat slightly above it, often 200 to 300 calories more. See [how many calories to build muscle](/blog/how-many-calories-to-build-muscle).

## Treat it as a starting point

Every formula is an average. Your real TDEE could be a couple of hundred calories higher or lower. The best test is your own data: eat close to your estimate for two or three weeks, log what you eat, and watch your weight trend. If it's steady, you've found maintenance. Read more in [what is TDEE](/blog/what-is-tdee) and [BMR vs TDEE](/blog/bmr-vs-tdee).

Point & Eat uses this same formula to set your starting targets, and can use activity from Apple Health or Garmin to adjust each day.`;

const FAQ = [
  { q: "What's the difference between BMR and TDEE?", a: "BMR is the energy you'd use lying still all day. TDEE adds everything else: daily movement, exercise and digestion. You'd eat around your TDEE to maintain weight, not your BMR." },
  { q: "Which activity level should I choose?", a: "Most people overestimate. If you have a desk job and work out three times a week, \"lightly active\" or \"moderately active\" is usually closer than \"very active\"." },
  { q: "How accurate is a TDEE calculator?", a: "It's an estimate based on averages. Use it as a starting point, then adjust based on how your weight changes over a few weeks." },
  { q: "Does TDEE change when I lose weight?", a: "Yes. A smaller body uses less energy, so recalculate after meaningful weight changes." },
];

export default function Page() {
  return (
    <ToolPage
      path="/tools/tdee-calculator"
      name="TDEE calculator"
      title="TDEE calculator"
      lead="Estimate how many calories you burn in a day, your maintenance calories, at every activity level. Runs in your browser."
      tool={<TdeeCalculator />}
      body={BODY}
      faq={FAQ}
      posts={["what-is-tdee", "bmr-vs-tdee", "how-many-calories-to-lose-weight"]}
      cta={{ title: "Know your maintenance? Track against it.", body: "Point & Eat estimates every meal from a photo and shows where your day lands." }}
    />
  );
}
