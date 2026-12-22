import type { ReactNode } from "react";
import { Card, Section } from "@/components/ui/primitives";
import { ACTIVITY_INFO, ACTIVITY_MULTIPLIER, type ActivityLevel } from "@/lib/nutrition/targets";

/**
 * Sources for every health figure the app shows (App Review Guideline 1.4.1).
 * Keep in step with src/lib/nutrition/targets.ts, src/lib/activity/exercise.ts,
 * src/lib/food-db.ts (pickReferenceMatch) and src/lib/health-score.ts.
 * Each link and figure was checked against the source on 2026-12-22.
 */
const SOURCES = {
  mifflin: { href: "https://pubmed.ncbi.nlm.nih.gov/2305711/", label: "Mifflin and others, 1990, American Journal of Clinical Nutrition" },
  fao: { href: "https://www.fao.org/4/y5686e/y5686e07.htm", label: "FAO/WHO/UNU, Human energy requirements, chapter 5" },
  hall: { href: "https://pubmed.ncbi.nlm.nih.gov/17848938/", label: "Hall, 2008, International Journal of Obesity" },
  obesity: { href: "https://pmc.ncbi.nlm.nih.gov/articles/PMC5819889/", label: "AHA/ACC/TOS guideline on overweight and obesity in adults, 2013" },
  protein: { href: "https://pubmed.ncbi.nlm.nih.gov/28642676/", label: "International Society of Sports Nutrition position stand on protein, 2017" },
  macros: { href: "https://www.nationalacademies.org/read/10490/chapter/13", label: "National Academies, Dietary Reference Intakes, chapter 11: Macronutrients and Healthful Diets" },
  fiber: { href: "https://pubmed.ncbi.nlm.nih.gov/26514720/", label: "Academy of Nutrition and Dietetics position on dietary fiber, 2015" },
  water: { href: "https://www.nationalacademies.org/read/10925/chapter/6", label: "National Academies, Dietary Reference Intakes, chapter 4: Water" },
  compendium: { href: "https://pubmed.ncbi.nlm.nih.gov/38242596/", label: "2024 Adult Compendium of Physical Activities" },
  usda: { href: "https://fdc.nal.usda.gov/", label: "USDA FoodData Central" },
  off: { href: "https://world.openfoodfacts.org/", label: "Open Food Facts" },
} as const;

function Source({ id }: { id: keyof typeof SOURCES }) {
  const s = SOURCES[id];
  return (
    <a href={s.href} target="_blank" rel="noopener noreferrer" className="block text-[13px] font-semibold text-primary underline underline-offset-2">
      Source: {s.label}
    </a>
  );
}

function Topic({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Section title={title}>
      <Card className="space-y-2 p-4 text-sm leading-relaxed text-fg-muted">{children}</Card>
    </Section>
  );
}

export function HowWeCalculate() {
  return (
    <div className="space-y-5">
      <Card className="border-warning/40 bg-warning/10 p-4 text-sm leading-relaxed">
        <b>These are estimates, not medical advice.</b> Talk to a doctor or registered dietitian before changing your diet, and especially if you are pregnant or nursing, have a medical condition or an eating
        disorder, or take medication. Never use Point &amp; Eat to check for allergens or to work out a medication dose.
      </Card>

      <Topic title="Meals from a photo or description">
        <p>AI looks at your photo or words, lists the foods it recognizes, and estimates the weight and nutrition of each one.</p>
        <p>
          <b className="text-fg">When USDA data is used.</b> For up to six foods in a meal, we look for the same basic food in the USDA database. If the names match and the calories are reasonably close to the AI&apos;s estimate, we use USDA&apos;s
          numbers for the estimated weight. If there is no good match, the AI&apos;s numbers stay. Each food shows where its numbers came from.
        </p>
        <p>
          <b className="text-fg">Limits.</b> A photo can&apos;t show exact weight, cooking oil, sauces or what is inside a dish, so an estimate can be well off. USDA data improves the numbers per gram, but the weight is still an estimate. Check
          the food and amount, and use Fix Results or the nutrition label when accuracy matters.
        </p>
        <Source id="usda" />
      </Topic>

      <Topic title="Labels, barcodes and restaurants">
        <p>Label scans read the numbers printed on the package. Barcode results come from Open Food Facts, which is written by volunteers, or from USDA, and can be out of date. Restaurant items use figures the restaurants publish.</p>
        <Source id="off" />
      </Topic>

      <Topic title="Resting energy">
        <p>We estimate the calories your body uses at rest with the Mifflin-St Jeor equation:</p>
        <p className="rounded-xl bg-muted p-3 text-[13px] text-fg">
          10 × weight (kg) + 6.25 × height (cm) − 5 × age, then + 5 for men or − 161 for women
        </p>
        <p>It was built from measurements of 498 healthy adults. Your own number can be higher or lower.</p>
        <Source id="mifflin" />
      </Topic>

      <Topic title="Daily energy and activity level">
        <p>We multiply resting energy by an activity level:</p>
        <ul className="space-y-1">
          {(Object.keys(ACTIVITY_MULTIPLIER) as ActivityLevel[]).map((k) => (
            <li key={k} className="flex justify-between gap-3">
              <span>{ACTIVITY_INFO[k].label}</span>
              <span className="tabular font-semibold text-fg">× {ACTIVITY_MULTIPLIER[k]}</span>
            </li>
          ))}
        </ul>
        <p>
          These steps are a widely used rule of thumb. For comparison, an international expert group describes light lifestyles as 1.40 to 1.69 times resting energy, active ones as 1.70 to 1.99, and vigorous ones as 2.00 to 2.40. Ours are lower, so
          you may need to adjust your target as you see your results.
        </p>
        <Source id="fao" />
      </Topic>

      <Topic title="Losing or gaining weight">
        <p>
          We count about 7,700 calories per kilogram (3,500 per pound). That is a rough rule: real change depends on your body and slows over time. We limit weight loss to at most 0.9 kg (2 lb) a week and 25% below your estimated daily energy, and
          gain to 15% above it.
        </p>
        <Source id="hall" />
        <p>We don&apos;t suggest less than 1,500 calories a day for men or 1,200 for women, unless your estimated daily energy is already lower. Those are the low ends of the ranges usually used in the guideline below.</p>
        <Source id="obesity" />
      </Topic>

      <Topic title="Protein, fat and carbs">
        <p>
          <b className="text-fg">Protein</b> is 1.4 to 2.2 grams per kilogram of body weight depending on your goal, and at most 35% of calories. Research supports 1.4 to 2.0 grams for most people who exercise.
        </p>
        <Source id="protein" />
        <p>
          <b className="text-fg">Fat</b> is about 28% of calories, or 0.6 grams per kilogram if that is more. <b className="text-fg">Carbs</b> are the calories left. For adults, the National Academies suggest 10 to 35% of calories from protein, 20 to
          35% from fat and 45 to 65% from carbs. High-protein goals can put carbs below that range.
        </p>
        <Source id="macros" />
      </Topic>

      <Topic title="Fiber and water">
        <p>Fiber is 14 grams per 1,000 calories.</p>
        <Source id="fiber" />
        <p>
          Water is 35 ml per kilogram of body weight, kept between 2 and 4.5 liters. This is a rule of thumb. For comparison, the National Academies list 3.7 liters a day for young men and 2.7 for young women, counting water in food and every drink.
          If a doctor has told you to limit fluids, follow that instead.
        </p>
        <Source id="water" />
      </Topic>

      <Topic title="Exercise">
        <p>
          Workout calories come from your body weight, time or distance, and typical energy costs for each activity. Runs with a distance use about 1 calorie per kilogram per kilometer. We subtract what you would have burned at rest. Numbers from a
          connected watch or app are that company&apos;s own estimates.
        </p>
        <Source id="compendium" />
      </Topic>

      <Topic title="Health Score">
        <p>The score shows how closely what you logged matches your own targets for calories, nutrients, water, activity and weight trend. We designed it to encourage steady habits. It is not a medical measurement and doesn&apos;t tell you how healthy you are.</p>
      </Topic>
    </div>
  );
}
