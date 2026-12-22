import { RECORDING, SCREEN, type Shot } from "./app-media";

/** Feature pages: /features/[slug]. Copy follows the claims rules (estimates, no accuracy %, no promises). */
export interface Feature {
  slug: string;
  name: string;
  short: string;
  title: string;
  metaTitle: string;
  description: string;
  lead: string;
  image: string;
  imageAlt: string;
  og: string;
  /** Real app screens or recordings that show the feature, shown in phone mockups. */
  phones: Shot[];
  points: Array<{ title: string; body: string }>;
  steps: string[];
  faq: Array<{ q: string; a: string }>;
}

export const FEATURES: Feature[] = [
  {
    slug: "photo-scan",
    name: "Photo scan",
    short: "Point your camera at a meal and get calories, protein, carbs and fat in seconds.",
    title: "Snap your plate. Get the macros.",
    metaTitle: "AI Photo Calorie Counter: Count Calories From a Picture",
    description: "Take a photo of your meal and Point & Eat estimates calories, protein, carbs and fat in seconds. Add more angles, edit anything, and log it in one tap.",
    lead: "Take a photo of what you're eating. Point & Eat names the foods, estimates the portions and works out the calories and macros, so you log a meal in seconds instead of minutes.",
    image: "/brand/photos/site/feature-photo-scan.jpg",
    imageAlt: "A phone held over a bowl of food, scanning it",
    og: "/og/photo-scan.png",
    phones: [SCREEN.camera, SCREEN.result],
    points: [
      { title: "Every food on the plate", body: "Each item gets its own line with a portion and its calories and macros, so a mixed plate isn't one mystery number." },
      { title: "More angles, better estimates", body: "Add up to three photos of a meal. Different angles help with portions that are hard to judge from above." },
      { title: "You have the final say", body: "Change a portion, swap an ingredient or add the dressing the camera couldn't see. The totals update as you edit." },
      { title: "Labeled as an estimate", body: "Results always show as estimates. When accuracy matters, scan the nutrition label instead." },
    ],
    steps: ["Open Point & Eat and tap the camera.", "Snap your meal from one or more angles.", "Check the foods and portions, adjust anything, and log it."],
    faq: [
      { q: "How accurate are photo estimates?", a: "They're estimates. Portions, hidden oils and sauces, and lighting can't always be judged from a photo, so results can be off. You can edit every item, and for packaged food the label scan reads the exact numbers." },
      { q: "What happens to my meal photos?", a: "Photos are used to estimate your meal and are deleted automatically after 90 days. See our Privacy Policy for who processes them." },
      { q: "Can I log a meal without a photo?", a: "Yes. You can describe it in words or by voice, scan a label or barcode, pick a restaurant item, or repeat a meal you've logged before." },
    ],
  },
  {
    slug: "label-scan",
    name: "Label & barcode scan",
    short: "Scan a nutrition label or barcode to log packaged food from its own numbers.",
    title: "Packaged food, logged from its own label.",
    metaTitle: "Nutrition label and barcode scanner",
    description: "Scan a nutrition facts label or barcode and Point & Eat logs packaged food from its published numbers, scaled to the amount you actually ate.",
    lead: "For anything with a nutrition label, Point & Eat reads the label itself. Scan the Nutrition Facts panel or the barcode, set how much you had, and it's logged.",
    image: "/brand/photos/site/feature-label-scan.jpg",
    imageAlt: "A phone scanning the nutrition label on a food package",
    og: "/og/label-scan.png",
    phones: [SCREEN.labelCamera, SCREEN.labelResult],
    points: [
      { title: "Reads the Nutrition Facts panel", body: "Calories, protein, carbs, fat, fiber, sugar and sodium come straight from the label you scan." },
      { title: "Barcodes too", body: "Scan the barcode on a package to find the product, then confirm the serving." },
      { title: "Your real portion", body: "Had one and a half servings? Set the amount and the numbers scale with it." },
      { title: "Remembered for next time", body: "Foods you scan are easy to log again, so your usual snacks take a single tap." },
    ],
    steps: ["Tap scan and point at the label or barcode.", "Check the serving size against what you ate.", "Log it, and find it in your recent foods next time."],
    faq: [
      { q: "Is the label scan more accurate than a photo of the food?", a: "Usually, yes. It uses the numbers printed on the package, so it's the best choice when accuracy matters. It's still worth checking the serving size." },
      { q: "What if the barcode isn't found?", a: "Scan the Nutrition Facts label instead, or enter the numbers yourself." },
    ],
  },
  {
    slug: "voice",
    name: "Voice & text logging",
    short: "Say what you ate, or type it. Point & Eat turns it into a log entry.",
    title: "Say what you ate. That's the log.",
    metaTitle: "Log food by voice or text",
    description: "Describe a meal out loud or in a sentence, like \"two eggs, toast with butter and a latte\", and Point & Eat estimates the calories and macros for each item.",
    lead: "No photo? No problem. Tell Point & Eat what you had, in your own words, and it breaks the meal into foods with estimated calories and macros.",
    image: "/brand/photos/site/feature-voice.jpg",
    imageAlt: "A person speaking into their phone at a kitchen counter",
    og: "/og/voice.png",
    phones: [RECORDING.describe, SCREEN.describe],
    points: [
      { title: "Plain language", body: "\"A turkey sandwich and a small bag of chips\" works. So does \"same breakfast as yesterday but with oat milk\"." },
      { title: "Hands busy? Talk.", body: "Tap the microphone and say it. Handy when you're cooking, driving home or just ate something earlier." },
      { title: "Itemized and editable", body: "Every food you mention becomes its own line you can adjust." },
      { title: "Uses what it knows about you", body: "Brands and habits you've taught it, like how you take your coffee, are applied automatically, and you can undo them." },
    ],
    steps: ["Tap describe, or the microphone.", "Say or type what you ate.", "Review the items and log the meal."],
    faq: [
      { q: "Do I need to be specific?", a: "More detail means a better estimate. Sizes, brands and how it was cooked all help, but a quick description still works." },
      { q: "Can I log something I ate earlier?", a: "Yes. Pick the day and the meal, then describe it." },
    ],
  },
  {
    slug: "restaurants",
    name: "Restaurant nutrition",
    short: "Pick items from popular chains, using the nutrition they publish.",
    title: "Eating out, without the guesswork.",
    metaTitle: "Restaurant calories and macros, from published nutrition",
    description: "Log meals from popular US restaurant chains using the nutrition information they publish. Search a chain, pick your order, and it's logged.",
    lead: "Many restaurant chains publish nutrition for their menus. Point & Eat includes items from 50+ popular US chains, so you can log your order from those published numbers.",
    image: "/brand/photos/site/feature-restaurant.jpg",
    imageAlt: "A restaurant meal on a table with a phone beside it",
    og: "/og/restaurants.png",
    phones: [RECORDING.restaurant, SCREEN.restaurantItems],
    points: [
      { title: "Published numbers", body: "Items come from each chain's own nutrition information, with the date we last checked it." },
      { title: "Search by chain and item", body: "Find the restaurant, pick what you ordered, and choose how many." },
      { title: "Anywhere else, snap it", body: "At a local spot without published nutrition, take a photo or describe the meal instead." },
      { title: "Browse before you go", body: "Every chain's menu is on our website too, so you can plan an order that fits your day." },
    ],
    steps: ["Tap restaurants and pick the chain.", "Choose your items and quantities.", "Log the order in one go."],
    faq: [
      { q: "Which restaurants are included?", a: "More than 50 popular US chains today. See the full list on our restaurant pages." },
      { q: "Are restaurant numbers exact?", a: "They're what the chain publishes. Real portions vary from store to store, and customizations change the totals." },
    ],
  },
  {
    slug: "goals",
    name: "Personal targets",
    short: "Daily calorie and macro targets for losing, maintaining or building.",
    title: "Targets that fit your life.",
    metaTitle: "Personal calorie and macro targets",
    description: "Point & Eat sets daily calorie and macro targets from your details and goal, whether you want to lose, maintain or build, and adjusts for your activity.",
    lead: "Tell Point & Eat your goal and a few details, and it suggests daily calorie, protein, carb and fat targets. Change them any time, or set your own.",
    image: "/brand/photos/site/feature-goals.jpg",
    imageAlt: "A balanced meal next to a phone showing daily progress rings",
    og: "/og/features.png",
    phones: [SCREEN.goal, SCREEN.plan],
    points: [
      { title: "Lose, maintain or build", body: "Weight loss isn't the only goal. Pick maintenance, muscle gain or performance and the targets follow." },
      { title: "Moves with your day", body: "Connect activity from Apple Health or Garmin and the day's target can account for the training you did." },
      { title: "Sensible limits", body: "Point & Eat warns you when a goal is aggressive, and suggests talking to a professional before big changes." },
      { title: "History you can restore", body: "Changed your targets and want the old ones back? Restore any recent version in one tap." },
    ],
    steps: ["Answer a few questions about you and your goal.", "Review the suggested targets.", "Adjust them whenever your plans change."],
    faq: [
      { q: "How are targets calculated?", a: "From a standard energy-needs formula (Mifflin–St Jeor) and your activity level, then adjusted for your goal. They're a starting point, not medical advice." },
      { q: "Can I set my own numbers?", a: "Yes. Enter calories and macros in grams or percentages." },
    ],
  },
  {
    slug: "progress",
    name: "Progress & coach",
    short: "Trends, streaks and a coach that answers questions about your own log.",
    title: "See the pattern, not just the day.",
    metaTitle: "Food log trends, weight progress and an AI coach",
    description: "Weekly averages, macro trends, weight progress and streaks, plus a coach you can ask about your own food log. See how your eating actually adds up.",
    lead: "Point & Eat turns your log into trends you can read at a glance, and a coach you can ask things like \"where is most of my sodium coming from?\"",
    image: "/brand/photos/site/feature-history.jpg",
    imageAlt: "A phone showing weekly calorie trends beside a cup of coffee",
    og: "/og/features.png",
    phones: [RECORDING.progress, SCREEN.coach],
    points: [
      { title: "Averages that mean something", body: "Days you didn't log are left out of averages, so a missed day doesn't skew the week." },
      { title: "Weight, smoothed", body: "Log weigh-ins and see the trend line instead of daily ups and downs." },
      { title: "Ask the coach", body: "Questions about your own meals and targets, answered with your log in mind. General information, not medical advice." },
      { title: "Export anytime", body: "Download your data as a spreadsheet whenever you like." },
    ],
    steps: ["Log as you go.", "Open Progress for weekly and monthly trends.", "Ask the coach when you want a second look."],
    faq: [
      { q: "Is the coach a dietitian?", a: "No. It's an AI assistant that gives general information based on your log. Talk to a doctor or registered dietitian for advice about your health." },
      { q: "Can I export my data?", a: "Yes, from Settings, as a CSV file." },
    ],
  },
];

export const getFeature = (slug: string) => FEATURES.find((f) => f.slug === slug) ?? null;
