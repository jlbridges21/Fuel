# pointandeat.com editorial brief

Point & Eat is an iPhone food tracker: point the camera at a meal and it **estimates** calories, protein, carbs and fat. Also: nutrition label and barcode scan (uses the printed numbers), voice/text logging ("two eggs, toast and a latte"), restaurant items from 50+ US chains' published nutrition, personal calorie and macro targets (Mifflin–St Jeor + activity + goal: lose, maintain, build), activity from Apple Health or Garmin can adjust the day's target, weight trend line, weekly averages, an AI coach that answers questions about your own log (general info, not medical advice), CSV export, no ads, data not sold. Pricing: 50 free scans, then $39.99/year or $6.99/month. Currently in early access (beta), not in the App Store yet.

Audience: people searching Google to lose weight, bulk, build muscle, cut, run, eat healthier, or track calories with less effort.

## File format

One file per article in `src/content/blog/<slug>.md`. Frontmatter is simple `key: value` lines (no YAML lists, no quotes needed, a colon inside the value is fine):

```
---
title: How to Bulk Without Getting Fat: A Lean Bulk Guide
description: 140–160 characters. Includes the primary keyword. Says what the reader gets.
date: 2026-12-11
category: Muscle & strength
image: blog/protein
imageAlt: Concrete description of the photo (see image list)
keywords: primary keyword, 4–6 secondary keywords, comma separated
---
```

Title: 50–65 characters, primary keyword near the front, Title Case. Categories (use exactly one of): `Weight loss`, `Muscle & strength`, `Running & endurance`, `Protein`, `Nutrition basics`, `Eating out`, `Meal planning`, `Food guides`, `Healthy habits`, `Recovery & mobility`.

Images (pick the closest; reuse is fine, vary within your set; imageAlt must describe that photo):
- `blog/counting-basics` — a plate of food with a phone, general tracking
- `blog/eating-out` — restaurant meal
- `blog/food-labels` — package nutrition label
- `blog/fueling-workouts` — food with workout gear
- `blog/macros` — balanced bowl: salmon, brown rice, avocado, greens
- `blog/meal-prep` — meal-prep containers
- `blog/protein` — chicken, eggs, Greek yogurt, lentils on a counter
- `blog/snacks` — assorted healthy snacks
- `site/burrito-bowl` — burrito bowl
- `site/smoothie-bowl` — smoothie bowl with fruit
- `site/sushi` — sushi
- `site/plate` — a plated home meal
- `site/feature-goals` — balanced meal next to a phone with progress rings
- `site/feature-history` — phone showing weekly trends beside coffee
- `breakfast` — breakfast spread

## Structure (every article)

1. **Answer first.** The first paragraph directly answers the search query in 2–4 sentences (featured-snippet style). No throat-clearing ("In this article…", "Have you ever…").
2. 1,200–1,700 words before the FAQ. H2 sections (`##`), H3 where useful. Never use `#` (H1 is the title).
3. At least one markdown table or numbered how-to list where it genuinely helps (quick numbers, food lists, example days, step-by-step).
4. A worked example with real arithmetic when numbers are involved (e.g., a 180 lb person, a 140 lb person).
5. 3–6 internal links, written naturally into sentences, to other articles and site pages from the URL list below. Link only URLs from the list.
6. One short section near the end (2–4 sentences, an H2 such as "Making it easier to track") that mentions Point & Eat naturally and links to a relevant page (`/features/photo-scan`, `/for/<goal>`, `/calorie-calculator`, a `/tools/...` page). Always say estimates. Never pushy. Do not mention Point & Eat anywhere else in the body.
7. **Cite research.** Back every number and research claim with a source you actually read: position stands (ISSN, ACSM, IOC), systematic reviews on PubMed/PMC, NIH ODS, CDC, USDA/Dietary Guidelines, AHA, WHO. Link it inline the first time, and list all sources in a `## Sources` section (`- [Title](URL), Organization or Journal, Year`) placed right before the FAQ. Never invent a study, statistic or URL.
8. End with `## FAQ` then 3–5 `### Question?` each followed by a 1–3 sentence plain answer. The FAQ must be the LAST section (the site parses it into FAQ schema).

## Voice

Plain, warm, practical, second person. Short sentences. Confident but honest about uncertainty. US units first, metric in parentheses where useful. Avoid em dashes (use commas, periods, parentheses). No emojis, no exclamation marks, no hype words ("game-changer", "unlock", "supercharge", "journey").

## Rules (non-negotiable, legal and safety)

- **No competitor apps named** (no other tracking apps or their brands). Restaurant chains are fine.
- **No result promises** ("lose 10 pounds in a month", "guaranteed"). Describe typical ranges with "about", "often", "many people".
- **No accuracy percentages** for Point & Eat; always call its numbers estimates.
- **Never fabricate** studies, statistics, quotes, experts or citations. Use only well-established figures (RDA 0.8 g/kg protein; 4/4/9/7 kcal per gram; ~3,500 kcal per pound is a rough rule of thumb that you should note is approximate; Dietary Guidelines for Americans; AMDR ranges; general sports-nutrition ranges like 1.2–2.0 g/kg protein, 3–12 g/kg carbs by training load; ~30–60 g carbs/hour for long endurance efforts, up to ~90 g for very long events with multiple carb types). Food numbers are "approximate, based on typical USDA values".
- **Safety:** no intake suggestions below about 1,200 kcal (women) / 1,500 kcal (men) without professional supervision; suggest a typical loss pace of about 0.5–1% of body weight (roughly 0.5–2 lb) per week as commonly cited; mention talking to a doctor or registered dietitian for medical conditions, pregnancy, medications, teens, or a history of disordered eating. Weight-loss articles include one brief, kind line that if tracking makes you anxious or food feels out of control, it's OK to step back and talk to a professional. No supplement recommendations beyond neutral mentions (protein powder as a food is fine).
- Not medical advice; don't diagnose.

## URL list (only link to these)

Existing articles: `/blog/calorie-counting-for-beginners`, `/blog/filling-snacks-under-200-calories`, `/blog/how-much-protein-do-you-need`, `/blog/how-to-read-a-nutrition-label`, `/blog/how-to-track-calories-eating-out`, `/blog/meal-prep-for-easy-tracking`, `/blog/what-are-macros`, `/blog/what-to-eat-before-and-after-workouts`

New articles (being written now, link freely):
- Weight loss: `/blog/how-to-lose-weight-counting-calories`, `/blog/calorie-deficit-explained`, `/blog/how-many-calories-to-lose-weight`, `/blog/weight-loss-plateau`, `/blog/why-weight-fluctuates-daily`, `/blog/how-fast-can-you-lose-weight`, `/blog/high-volume-low-calorie-foods`, `/blog/how-to-lose-weight-without-being-hungry`, `/blog/weekend-overeating`, `/blog/how-to-keep-weight-off`
- Muscle & strength: `/blog/how-to-lean-bulk`, `/blog/lean-bulk-vs-dirty-bulk`, `/blog/how-many-calories-to-build-muscle`, `/blog/how-to-cut`, `/blog/body-recomposition`, `/blog/healthy-high-calorie-foods`, `/blog/protein-timing`, `/blog/how-to-gain-weight-skinny`, `/blog/what-to-eat-to-build-muscle`, `/blog/macros-for-muscle-gain`
- Running & endurance: `/blog/how-many-calories-do-runners-need`, `/blog/what-to-eat-before-a-run`, `/blog/carb-loading`, `/blog/fueling-long-runs`, `/blog/running-for-weight-loss`, `/blog/marathon-training-nutrition`, `/blog/what-to-eat-after-a-run`, `/blog/hydration-for-runners`, `/blog/what-to-eat-on-rest-days`
- Protein & food guides: `/blog/high-protein-breakfast-ideas`, `/blog/high-protein-snacks`, `/blog/vegetarian-protein-sources`, `/blog/how-to-hit-your-protein-goal`, `/blog/protein-in-common-foods`, `/blog/cheap-high-protein-foods`, `/blog/high-fiber-foods`, `/blog/calories-in-alcohol`, `/blog/calories-in-coffee-drinks`, `/blog/healthy-fast-food-orders`
- Basics & habits: `/blog/what-is-tdee`, `/blog/bmr-vs-tdee`, `/blog/portion-sizes-without-a-scale`, `/blog/how-to-stay-consistent-tracking-food`, `/blog/does-calorie-counting-work`, `/blog/hidden-calories`, `/blog/how-to-log-meals-with-photos`, `/blog/how-to-track-homemade-meals`, `/blog/intermittent-fasting-and-calories`, `/blog/healthy-eating-on-a-budget`

High-intent (added 2026-12-16): `/blog/how-many-calories-should-i-eat`, `/blog/count-calories-from-a-picture`, `/blog/ai-calorie-tracker`, `/blog/calorie-counter-vs-macro-tracker`, `/blog/how-to-choose-a-calorie-counter-app`. Restaurant rankings: `/restaurants/high-protein`, `/restaurants/low-calorie`. Contextual links are also added automatically by `src/lib/site/autolink.ts`.

Goal pages: `/for/weight-loss`, `/for/muscle-gain`, `/for/bulking`, `/for/cutting`, `/for/runners`, `/for/beginners`, `/for/busy-people`, `/for/high-protein`, `/for/maintenance`, `/for/healthy-eating`

Tools: `/calorie-calculator` (calories + macros), `/tools/tdee-calculator`, `/tools/protein-calculator`, `/tools/calorie-deficit-calculator`, `/tools`

Other: `/features/photo-scan`, `/features/label-scan`, `/features/voice`, `/features/restaurants`, `/features/goals`, `/features/progress`, `/restaurants` and chain pages `/restaurants/<id>` for: mcdonalds, chick-fil-a, starbucks, taco-bell, wendys, burger-king, subway, chipotle, dunkin, dominos, panera, popeyes, sonic, panda-express, kfc, arbys, jersey-mikes, five-guys, raising-canes, whataburger, zaxbys, olive-garden, applebees, waffle-house, texas-roadhouse. `/glossary`, `/how-it-works`, `/pricing`.
