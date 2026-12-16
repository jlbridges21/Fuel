/**
 * Contextual internal links for blog posts. Each post gets up to MAX_LINKS extra
 * links: the first plain-text mention of a phrase below becomes a link to its
 * page, unless the post already links there or is that page. Headings, existing
 * links, code, tables and the Sources/FAQ sections are left untouched, so the
 * result reads like hand-placed links. Longer phrases win over shorter ones.
 */

const MAX_LINKS = 8;

/** [phrases, href]. Money pages (calculators, features, goal pages) first. */
const ANCHORS: Array<[string[], string]> = [
  [["calorie calculator", "calorie and macro calculator", "daily calorie target", "calorie target", "starting target", "maintenance number"], "/calorie-calculator"],
  [["TDEE calculator"], "/tools/tdee-calculator"],
  [["protein calculator", "grams of protein a day", "protein a day"], "/tools/protein-calculator"],
  [["calorie deficit calculator", "deficit calculator"], "/tools/calorie-deficit-calculator"],
  [["photo calorie counter", "calories from a photo", "photo of your meal", "photo of your plate"], "/features/photo-scan"],
  [["barcode", "nutrition label scanner"], "/features/label-scan"],
  [["restaurant nutrition", "published nutrition information"], "/restaurants"],
  [["high-protein fast food", "high protein fast food"], "/restaurants/high-protein"],
  [["low-calorie fast food", "low calorie fast food"], "/restaurants/low-calorie"],

  [["count calories from a picture", "counting calories from a photo"], "/blog/count-calories-from-a-picture"],
  [["AI calorie tracker", "AI calorie counter"], "/blog/ai-calorie-tracker"],
  [["calorie counter app", "calorie tracking app", "food tracking app"], "/blog/how-to-choose-a-calorie-counter-app"],
  [["tracking macros", "macro tracking", "count macros"], "/blog/calorie-counter-vs-macro-tracker"],
  [["how many calories you should eat", "how many calories to eat", "daily calorie needs"], "/blog/how-many-calories-should-i-eat"],

  [["maintenance calories", "total daily energy expenditure", "TDEE"], "/blog/what-is-tdee"],
  [["basal metabolic rate", "BMR"], "/blog/bmr-vs-tdee"],
  [["calorie deficit"], "/blog/calorie-deficit-explained"],
  [["calorie surplus"], "/blog/how-many-calories-to-build-muscle"],
  [["macros", "macronutrients"], "/blog/what-are-macros"],
  [["weight loss plateau", "plateau"], "/blog/weight-loss-plateau"],
  [["water weight", "daily weight fluctuations", "weight fluctuates"], "/blog/why-weight-fluctuates-daily"],
  [["lean bulk", "lean bulking"], "/blog/how-to-lean-bulk"],
  [["dirty bulk"], "/blog/lean-bulk-vs-dirty-bulk"],
  [["body recomposition", "recomp"], "/blog/body-recomposition"],
  [["cutting phase", "cutting diet"], "/blog/how-to-cut"],
  [["protein per meal"], "/blog/how-much-protein-per-meal"],
  [["protein timing"], "/blog/protein-timing"],
  [["daily protein", "protein target", "protein goal"], "/blog/how-to-hit-your-protein-goal"],
  [["how much protein you need", "protein needs"], "/blog/how-much-protein-do-you-need"],
  [["high-protein snacks", "high protein snacks"], "/blog/high-protein-snacks"],
  [["high-protein breakfast", "protein breakfast"], "/blog/high-protein-breakfast-ideas"],
  [["plant protein", "plant-based protein", "vegetarian protein"], "/blog/vegetarian-protein-sources"],
  [["whey"], "/blog/whey-vs-plant-protein"],
  [["fiber"], "/blog/high-fiber-foods"],
  [["added sugar", "added sugars"], "/blog/how-much-sugar-per-day"],
  [["saturated fat", "healthy fats", "unsaturated fat"], "/blog/good-vs-bad-fats"],
  [["complex carbs", "simple carbs", "whole grains"], "/blog/complex-vs-simple-carbs"],
  [["omega-3"], "/blog/omega-3-foods"],
  [["hidden calories", "cooking oil", "salad dressing"], "/blog/hidden-calories"],
  [["nutrition label", "Nutrition Facts label", "serving size"], "/blog/how-to-read-a-nutrition-label"],
  [["portion sizes", "portion size", "food scale"], "/blog/portion-sizes-without-a-scale"],
  [["meal prep", "batch cooking"], "/blog/meal-prep-for-easy-tracking"],
  [["homemade meals", "recipe"], "/blog/how-to-track-homemade-meals"],
  [["eating out", "restaurant meals"], "/blog/how-to-track-calories-eating-out"],
  [["fast food"], "/blog/healthy-fast-food-orders"],
  [["alcohol"], "/blog/calories-in-alcohol"],
  [["latte", "coffee drinks"], "/blog/calories-in-coffee-drinks"],
  [["intermittent fasting"], "/blog/intermittent-fasting-and-calories"],
  [["volume eating", "high-volume foods", "low-calorie foods"], "/blog/high-volume-low-calorie-foods"],
  [["feel full", "stay full", "hunger"], "/blog/how-to-lose-weight-without-being-hungry"],
  [["weekends", "weekend"], "/blog/weekend-overeating"],
  [["sleep"], "/blog/sleep-and-weight-loss"],
  [["steps a day", "daily steps", "walking"], "/blog/how-many-steps-to-lose-weight"],
  [["belly fat", "waist circumference"], "/blog/how-to-lose-belly-fat"],
  [["cardio or weights", "cardio vs weights", "cardio and weights"], "/blog/cardio-vs-weights-for-fat-loss"],
  [["metabolism"], "/blog/does-metabolism-slow-with-age"],
  [["sugar cravings", "cravings"], "/blog/how-to-stop-sugar-cravings"],
  [["consistency", "tracking consistently"], "/blog/how-to-stay-consistent-tracking-food"],
  [["keep the weight off", "maintenance phase"], "/blog/how-to-keep-weight-off"],
  [["weight loss pace", "rate of weight loss", "lose weight safely"], "/blog/how-fast-can-you-lose-weight"],
  [["low carb", "low-carb", "low fat", "low-fat"], "/blog/low-carb-vs-low-fat"],
  [["creatine"], "/blog/creatine-what-research-says"],
  [["DOMS", "muscle soreness"], "/blog/why-am-i-sore-doms"],
  [["muscle recovery", "recovery"], "/blog/muscle-recovery-tips"],
  [["foam roll", "foam rolling", "foam roller"], "/blog/foam-rolling"],
  [["stretching routine", "stretching"], "/blog/best-stretching-routine"],
  [["dynamic warm-up", "warm-up"], "/blog/stretches-before-running"],
  [["cool-down"], "/blog/stretches-after-running"],
  [["shin splints"], "/blog/shin-splints"],
  [["knee pain", "runner's knee"], "/blog/knee-pain-running"],
  [["carb loading", "carb-loading"], "/blog/carb-loading"],
  [["long run", "long runs"], "/blog/fueling-long-runs"],
  [["marathon"], "/blog/marathon-training-nutrition"],
  [["hydration", "dehydration", "sweat rate"], "/blog/hydration-for-runners"],
  [["caffeine"], "/blog/caffeine-before-running"],
  [["fasted"], "/blog/fasted-running"],
  [["rest day", "rest days"], "/blog/what-to-eat-on-rest-days"],
  [["calories burned running", "calories running burns"], "/blog/calories-burned-running"],
  [["calories runners need", "runner's calorie needs"], "/blog/how-many-calories-do-runners-need"],
  [["water a day", "drink enough water"], "/blog/how-much-water-per-day"],
  [["on a budget", "budget"], "/blog/healthy-eating-on-a-budget"],
];

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const PATTERNS = ANCHORS.flatMap(([phrases, href]) => phrases.map((p) => ({ phrase: p, href })))
  .sort((a, b) => b.phrase.length - a.phrase.length)
  .map(({ phrase, href }) => ({
    href,
    // A one-word anchor ("sleep", "fiber") is only relevant inside the same topic.
    sameTopicOnly: !phrase.includes(" ") && href.startsWith("/blog/"),
    // Case-insensitive, except all-caps abbreviations (TDEE, BMR, DOMS), which must match exactly.
    re: new RegExp(`(?<![\\w-])${esc(phrase)}(?![\\w-])`, phrase === phrase.toUpperCase() ? "" : "i"),
  }));

/** Restaurant chains link to their nutrition page the first time a post names them. */
export function chainAnchors(chains: Array<{ id: string; name: string }>) {
  return chains.map((c) => ({ href: `/restaurants/${c.id}`, re: new RegExp(`(?<![\\w-])${esc(c.name).replace(/'/g, "['’]")}(?![\\w-])`) }));
}

/** Adds contextual links to one post's markdown body. */
export function autolink(
  body: string,
  selfHref: string,
  extra: Array<{ href: string; re: RegExp }> = [],
  topic?: { category: string; categoryOf: (href: string) => string | undefined },
): string {
  const linked = new Set([...body.matchAll(/\]\((\/[^)\s#]*)/g)].map((m) => m[1]));
  linked.add(selfHref);
  // Stop before the reference sections.
  const cut = body.search(/^## (Sources|FAQ)\s*$/m);
  const head = cut >= 0 ? body.slice(0, cut) : body;
  const tail = cut >= 0 ? body.slice(cut) : "";
  const patterns: Array<{ href: string; re: RegExp; sameTopicOnly?: boolean }> = [...PATTERNS, ...extra].filter(
    (p) => !("sameTopicOnly" in p && p.sameTopicOnly) || !topic || topic.categoryOf(p.href) === topic.category,
  );
  let added = 0;

  const lines = head.split("\n");
  // Skip the answer-first opening paragraph, so the snippet Google quotes stays clean.
  let firstParaDone = false;
  let inCode = false;
  for (let li = 0; li < lines.length && added < MAX_LINKS; li++) {
    const line = lines[li];
    if (line.startsWith("```")) inCode = !inCode;
    if (inCode || !line.trim() || line.startsWith("#") || line.startsWith("|") || line.startsWith("    ") || line.startsWith(">")) {
      continue;
    }
    if (!firstParaDone) {
      firstParaDone = true;
      continue;
    }
    // Protect existing links, inline code and bold text from being linked inside.
    const shielded: string[] = [];
    let text = line.replace(/\[[^\]]*\]\([^)]*\)|`[^`]*`|\*\*[^*]+\*\*/g, (m) => {
      shielded.push(m);
      return `\u0000${shielded.length - 1}\u0000`;
    });
    let lineLinks = 0;
    for (const { href, re } of patterns) {
      if (added >= MAX_LINKS || lineLinks >= 2) break;
      if (linked.has(href)) continue;
      const m = re.exec(text);
      if (!m) continue;
      const replacement = `[${m[0]}](${href})`;
      shielded.push(replacement);
      text = text.slice(0, m.index) + `\u0000${shielded.length - 1}\u0000` + text.slice(m.index + m[0].length);
      linked.add(href);
      added++;
      lineLinks++;
    }
    lines[li] = text.replace(/\u0000(\d+)\u0000/g, (_, i) => shielded[Number(i)]);
  }
  return lines.join("\n") + tail;
}
