/**
 * Goal landing pages: /for/[slug]. One page per audience who searches for help
 * with a specific goal. Copy follows the claims rules: estimates, no results
 * promises, no accuracy percentages, no competitor names.
 */
import { PEOPLE, RECORDING, SCREEN, type Shot } from "./app-media";

export interface GoalPage {
  slug: string;
  /** Short label for menus and cards. */
  name: string;
  /** One line for cards and the hub. */
  short: string;
  metaTitle: string;
  description: string;
  eyebrow: string;
  title: string;
  lead: string;
  image: string;
  imageAlt: string;
  /** The problem, in the reader's words. */
  problem: { title: string; body: string };
  /** How Point & Eat helps with this goal. */
  how: Array<{ title: string; body: string; href?: string }>;
  /** The plain-language playbook for the goal. */
  playbook: { title: string; intro: string; steps: Array<{ title: string; body: string }> };
  /** An example day of eating, shown as a table. All numbers are rough estimates. */
  sampleDay?: { title: string; note: string; rows: Array<[string, string, number, number]> };
  tool: { href: string; label: string; body: string };
  posts: string[];
  faq: Array<{ q: string; a: string }>;
}

export const GOALS: GoalPage[] = [
  {
    slug: "weight-loss",
    name: "Lose weight",
    short: "A calorie target that fits, and meals logged in seconds so you actually stick with it.",
    metaTitle: "Calorie counter app for weight loss: track food from a photo",
    description: "Lose weight by tracking calories without the busywork. Snap a photo and Point & Eat estimates calories and macros, against a target built for steady, sustainable loss.",
    eyebrow: "For weight loss",
    title: "Lose weight without living in a food diary.",
    lead: "A modest calorie deficit is still the most reliable way to lose weight. The hard part is tracking it for long enough to matter. Point & Eat makes logging a meal take seconds, so you can keep going after the first week.",
    image: "/brand/photos/site/feature-goals.jpg",
    imageAlt: "A balanced meal next to a phone showing daily progress rings",
    problem: {
      title: "Most diets don't fail on knowledge. They fail on effort.",
      body: "You probably know that eating a bit less than you burn leads to weight loss. What wears people down is searching databases, weighing every ingredient and guessing at restaurant meals three times a day. When logging feels like homework, people stop, and the progress stops with it.",
    },
    how: [
      { title: "A sensible target", body: "Point & Eat estimates your maintenance calories, then suggests a moderate deficit. It warns you when a goal looks aggressive instead of pushing you toward crash dieting.", href: "/features/goals" },
      { title: "Log a plate in seconds", body: "Point your camera at a meal and get an itemized estimate of calories, protein, carbs and fat. Edit anything before you save it.", href: "/features/photo-scan" },
      { title: "Packaged food from the label", body: "Scan the Nutrition Facts panel or barcode and log from the printed numbers, scaled to what you actually ate.", href: "/features/label-scan" },
      { title: "See the trend, not the noise", body: "A smoothed weight trend and weekly calorie averages show whether things are moving, even when the scale jumps around day to day.", href: "/features/progress" },
    ],
    playbook: {
      title: "The weight loss playbook, in five steps",
      intro: "No detox, no banned foods. Just the basics that work for most people, done consistently.",
      steps: [
        { title: "Find your maintenance calories", body: "Estimate how much you burn in a day (your TDEE). Our calculator uses the same Mifflin–St Jeor formula as the app." },
        { title: "Eat a little less, not a lot less", body: "A deficit of roughly 300 to 500 calories a day is a common, sustainable starting point. Bigger isn't better if you can't stick with it." },
        { title: "Keep protein up", body: "Protein helps you feel full and helps hold on to muscle while you lose fat. Many people aim for each meal to have a solid protein source." },
        { title: "Track the weekly average", body: "Single days don't matter much. Your average over a week, and your weight trend over three or four weeks, tell the real story." },
        { title: "Adjust slowly", body: "If your trend hasn't moved in three or four weeks, trim about 100 to 200 calories or add a little activity. Then wait again." },
      ],
    },
    sampleDay: {
      title: "An example 1,700-calorie day",
      note: "Rough estimates for illustration only. Your target depends on your body, activity and goal.",
      rows: [
        ["Breakfast", "Greek yogurt, berries, a handful of granola", 330, 25],
        ["Lunch", "Chicken salad wrap with a side of fruit", 520, 38],
        ["Snack", "Apple and a string cheese", 175, 7],
        ["Dinner", "Salmon, roasted potatoes, green beans", 560, 38],
        ["Evening", "Hot cocoa with milk", 150, 8],
      ],
    },
    tool: { href: "/tools/calorie-deficit-calculator", label: "Calorie deficit calculator", body: "See how many calories to eat to lose weight, and roughly how long it might take." },
    posts: ["how-to-lose-weight-counting-calories", "calorie-deficit-explained", "how-many-calories-to-lose-weight", "weight-loss-plateau", "high-volume-low-calorie-foods", "how-to-lose-weight-without-being-hungry"],
    faq: [
      { q: "Is Point & Eat a weight loss program?", a: "No. It's a food tracking tool. It estimates what's in your meals and shows how your day compares with a target you choose. It doesn't prescribe a diet, and its numbers are estimates." },
      { q: "How many calories should I eat to lose weight?", a: "It depends on your size, age, sex and activity. A common approach is to estimate maintenance calories and eat about 300 to 500 fewer. Try our calorie deficit calculator for a starting estimate, and talk to a doctor if you have a medical condition." },
      { q: "Do I have to log every single thing?", a: "Logging most of what you eat, most days, is enough to see patterns. Quick photo and voice logging make it easier to capture the meals people usually skip." },
      { q: "What if counting calories makes me anxious?", a: "That's worth listening to. It's fine to step back from tracking, and if food feels out of control, please talk to a doctor or a registered dietitian." },
    ],
  },
  {
    slug: "muscle-gain",
    name: "Build muscle",
    short: "Hit your protein and calorie targets every day, without a spreadsheet.",
    metaTitle: "Macro tracker for building muscle: protein and calories from a photo",
    description: "Building muscle takes enough protein and enough calories, consistently. Point & Eat estimates both from a photo of your meal, against targets built for muscle gain.",
    eyebrow: "For building muscle",
    title: "Train hard. Eat enough. Know you did.",
    lead: "Muscle is built in the gym and paid for in the kitchen. Point & Eat shows your protein and calories at a glance, so you know whether today's eating supported today's training.",
    image: "/brand/photos/blog/protein.jpg",
    imageAlt: "Chicken, eggs, Greek yogurt and lentils arranged on a kitchen counter",
    problem: {
      title: "Most lifters undereat protein, calories, or both.",
      body: "It's easy to feel like you eat a lot and still come up short. A big lunch and a skipped breakfast can leave you 50 grams of protein under target without noticing. Guessing works until progress stalls and you can't tell why.",
    },
    how: [
      { title: "Protein front and center", body: "See protein for every meal and how much is left for the day, so you can plan the next meal around it.", href: "/features/goals" },
      { title: "Fast enough for five meals a day", body: "Snap a photo, scan a shake's label, or say \"three eggs and two toast\". Logging keeps up with how often you eat.", href: "/features/photo-scan" },
      { title: "Repeat meals in one tap", body: "Lifters eat the same things a lot. Your usual meals and the foods you scan are easy to log again.", href: "/features/label-scan" },
      { title: "Targets that move with training", body: "Connect Apple Health or Garmin and your daily target can account for the training you did.", href: "/features/goals" },
    ],
    playbook: {
      title: "The muscle-building nutrition playbook",
      intro: "Training drives muscle growth. Food makes sure your body has what it needs to respond.",
      steps: [
        { title: "Eat at or slightly above maintenance", body: "A small surplus, often around 200 to 300 calories a day, supports muscle gain while limiting fat gain." },
        { title: "Set a protein range", body: "Sports-nutrition guidance commonly cites about 1.6 to 2.2 grams per kilogram (about 0.7 to 1 gram per pound) for people trying to build muscle." },
        { title: "Spread protein across the day", body: "Three to five meals with a meaningful protein source each is easier than one giant protein dinner." },
        { title: "Don't fear carbs", body: "Carbohydrates fuel hard training. Fill the rest of your calories with carbs and fat you enjoy." },
        { title: "Watch the monthly trend", body: "A slow, steady gain on the scale plus rising strength is the signal. If weight climbs fast, trim the surplus." },
      ],
    },
    sampleDay: {
      title: "An example 2,800-calorie, 170 g protein day",
      note: "Rough estimates for illustration only.",
      rows: [
        ["Breakfast", "3 eggs, 2 slices toast, banana", 520, 25],
        ["Lunch", "Chicken burrito bowl with rice and beans", 780, 50],
        ["Pre-workout", "Bagel with peanut butter", 420, 14],
        ["Post-workout", "Protein shake with milk", 280, 35],
        ["Dinner", "Lean beef, pasta, side salad", 800, 46],
      ],
    },
    tool: { href: "/tools/protein-calculator", label: "Protein calculator", body: "Get a protein range for your weight and goal in a few seconds." },
    posts: ["what-to-eat-to-build-muscle", "macros-for-muscle-gain", "how-many-calories-to-build-muscle", "protein-timing", "how-to-hit-your-protein-goal", "high-protein-snacks"],
    faq: [
      { q: "How much protein do I need to build muscle?", a: "Sports-nutrition guidance commonly cites roughly 1.6 to 2.2 g per kilogram of body weight a day for people focused on muscle gain. Our protein calculator turns that into grams for you." },
      { q: "Can Point & Eat count my protein shake?", a: "Yes. Scan the label or barcode on the tub and set how many scoops, or describe it by voice." },
      { q: "Do I need to bulk to build muscle?", a: "Not always. Beginners and people returning to training can often build muscle near maintenance. A small surplus usually helps more experienced lifters." },
    ],
  },
  {
    slug: "bulking",
    name: "Bulk",
    short: "A lean bulk with a real surplus, not guesswork and a closet of tight shirts.",
    metaTitle: "Bulking calorie tracker: lean bulk with less guesswork",
    description: "Run a lean bulk with a real number. Point & Eat sets a modest surplus and estimates calories and protein from a photo of each meal.",
    eyebrow: "For bulking",
    title: "Bulk on purpose, not by accident.",
    lead: "A good bulk is a controlled surplus. Too little and you spin your wheels. Too much and you spend months cutting it back off. Point & Eat shows exactly where your day lands.",
    image: "/brand/photos/site/burrito-bowl.jpg",
    imageAlt: "A burrito bowl with rice, beans, chicken and vegetables",
    problem: {
      title: "\"Eat everything\" is not a plan.",
      body: "Dirty bulks pile on fat. Under-eating bulks go nowhere. Without numbers it's hard to know which one you're running, especially when you're eating out, eating fast and eating often.",
    },
    how: [
      { title: "A surplus you choose", body: "Pick a goal of building muscle and Point & Eat adds a modest surplus to your maintenance estimate. Adjust it any time.", href: "/features/goals" },
      { title: "Big meals, logged fast", body: "A plate piled high is still one photo. Each food is listed separately so you can tweak portions.", href: "/features/photo-scan" },
      { title: "Weight trend, smoothed", body: "See your average rate of gain per week, not the daily water-weight swings.", href: "/features/progress" },
      { title: "Restaurant orders covered", body: "Log orders from 25 popular chains from their published nutrition.", href: "/features/restaurants" },
    ],
    playbook: {
      title: "How to run a lean bulk",
      intro: "The goal is to gain mostly muscle, slowly, while getting stronger.",
      steps: [
        { title: "Start from maintenance", body: "Estimate your TDEE, then add roughly 200 to 300 calories a day (often less for experienced lifters)." },
        { title: "Aim for a slow rate of gain", body: "Many lifters target about 0.25 to 0.5% of body weight a week. Faster usually means more fat." },
        { title: "Keep protein high", body: "Roughly 1.6 to 2.2 g per kilogram a day is a commonly cited range." },
        { title: "Use calorie-dense foods", body: "If you struggle to eat enough, lean on nuts, olive oil, whole milk, rice, oats and dried fruit." },
        { title: "Review every two to four weeks", body: "Gaining too fast? Drop 100 to 200 calories. Not gaining at all? Add the same." },
      ],
    },
    tool: { href: "/calorie-calculator", label: "Calorie and macro calculator", body: "Choose \"Build muscle\" to see a starting surplus and macros." },
    posts: ["how-to-lean-bulk", "lean-bulk-vs-dirty-bulk", "healthy-high-calorie-foods", "how-to-gain-weight-skinny", "how-many-calories-to-build-muscle"],
    faq: [
      { q: "How big should my calorie surplus be?", a: "A common starting point is about 200 to 300 calories over maintenance, adjusted based on your weight trend after a few weeks." },
      { q: "How fast should I gain weight on a bulk?", a: "Many lifters aim for about 0.25 to 0.5% of body weight per week. Beginners can often gain a little faster while staying lean." },
      { q: "Can I bulk on fast food?", a: "You can fit it in. Point & Eat includes published nutrition for 25 popular chains, so you can see how an order fits your day." },
    ],
  },
  {
    slug: "cutting",
    name: "Cut",
    short: "Lose fat, keep muscle. Protein and calories tracked without the busywork.",
    metaTitle: "Cutting diet tracker: lose fat and keep muscle",
    description: "Cut while keeping protein high. Point & Eat estimates calories and protein from a photo of every meal, against a deficit that protects your training.",
    eyebrow: "For cutting",
    title: "Cut the fat. Keep the work you put in.",
    lead: "A cut is a calorie deficit with one extra rule: protect your muscle. That means a sensible deficit, plenty of protein and continued training. Point & Eat keeps all three in view.",
    image: "/brand/photos/blog/macros.jpg",
    imageAlt: "A balanced bowl with salmon, brown rice, avocado and leafy greens",
    problem: {
      title: "Cuts get sloppy around week four.",
      body: "Motivation fades, hunger rises and the logging gets loose. The bites, sauces and weekend meals you stop counting are often exactly where the deficit disappears.",
    },
    how: [
      { title: "Protein you can see", body: "Your protein target sits right next to calories, so you don't let it slide as food intake drops.", href: "/features/goals" },
      { title: "Catch the hidden calories", body: "Add the oil, dressing or sauce the camera can't see. Every item is editable.", href: "/features/photo-scan" },
      { title: "Weekly averages", body: "Days you don't log are left out of averages, so the numbers reflect what you actually tracked.", href: "/features/progress" },
      { title: "Ask the coach", body: "\"Where are most of my calories coming from this week?\" Get an answer based on your own log.", href: "/features/progress" },
    ],
    playbook: {
      title: "How to cut without losing muscle",
      intro: "The basics that most evidence-based coaching agrees on.",
      steps: [
        { title: "Set a moderate deficit", body: "Losing about 0.5 to 1% of body weight per week is a commonly cited range that helps preserve muscle." },
        { title: "Raise protein, not lower it", body: "Many lifters aim for the top of the 1.6 to 2.2 g/kg range while cutting." },
        { title: "Keep lifting heavy", body: "Training gives your body a reason to keep muscle. Volume can drop a little; intensity should stay." },
        { title: "Plan for hunger", body: "Lean on high-volume, high-fiber foods and keep protein at every meal." },
        { title: "Know when to stop", body: "Set an end date. Long cuts get harder, and a planned move to maintenance is part of the plan." },
      ],
    },
    tool: { href: "/tools/calorie-deficit-calculator", label: "Calorie deficit calculator", body: "Set a target rate of loss and see the daily calories that match it." },
    posts: ["how-to-cut", "body-recomposition", "high-volume-low-calorie-foods", "hidden-calories", "weight-loss-plateau"],
    faq: [
      { q: "How long should a cut last?", a: "Many people run cuts of 8 to 16 weeks, then spend time at maintenance. It depends on where you start and how you feel." },
      { q: "Will I lose muscle on a cut?", a: "Some loss is possible, but high protein, continued strength training and a moderate deficit all help preserve muscle." },
      { q: "Should I track on weekends too?", a: "Yes, if you can. Weekends are often where a weekly deficit gets erased. Quick photo logging makes that easier." },
    ],
  },
  {
    slug: "runners",
    name: "Runners",
    short: "Fuel your training. Targets that move with your miles.",
    metaTitle: "Nutrition tracker for runners: fuel your training",
    description: "Fuel long runs and rest days differently. Point & Eat estimates calories and carbs from a photo and adjusts targets with Apple Health or Garmin activity.",
    eyebrow: "For runners",
    title: "Fuel the miles. Recover for the next ones.",
    lead: "Whether you're training for your first 5K or your tenth marathon, what you eat shapes how you run. Point & Eat makes it simple to see whether you ate enough to support the training you did.",
    image: "/brand/photos/blog/fueling-workouts.jpg",
    imageAlt: "Pre-workout food on a counter next to running shoes and a water bottle",
    problem: {
      title: "Under-fueling is common, and it's sneaky.",
      body: "Long runs burn a lot of energy, but they can also blunt appetite. Many runners eat roughly the same on a 15-mile day as a rest day, then wonder why the next workout feels flat.",
    },
    how: [
      { title: "Activity-aware targets", body: "Connect Apple Health or Garmin and the day's target can account for the miles you ran.", href: "/features/goals" },
      { title: "Carbs at a glance", body: "See carbohydrate grams for every meal, which matters most on hard and long days.", href: "/features/goals" },
      { title: "Log the gel, too", body: "Scan the label on your gels, chews and drink mix so race-day fueling is part of the picture.", href: "/features/label-scan" },
      { title: "Fast post-run logging", body: "Too tired to type? Snap the recovery meal or just say what you ate.", href: "/features/voice" },
    ],
    playbook: {
      title: "Runner nutrition basics",
      intro: "General guidance used widely in sports nutrition. Your needs depend on your body and your training.",
      steps: [
        { title: "Match carbs to training load", body: "Sports-nutrition ranges run from about 3 to 5 g/kg on light days up to 6 to 10 g/kg or more during heavy training." },
        { title: "Eat before you run long", body: "A carb-based meal 2 to 4 hours before, or a small snack 30 to 60 minutes before, helps most people." },
        { title: "Fuel during long efforts", body: "For runs over about 90 minutes, about 30 to 60 g of carbs an hour is commonly cited." },
        { title: "Recover with carbs and protein", body: "A meal or snack with both, within a couple of hours after hard sessions, supports recovery." },
        { title: "Don't slash rest-day food", body: "Recovery happens on rest days. Eat a little less if you like, but keep protein steady." },
      ],
    },
    tool: { href: "/tools/tdee-calculator", label: "TDEE calculator", body: "Estimate how many calories you burn on training days and rest days." },
    posts: ["how-many-calories-do-runners-need", "what-to-eat-before-a-run", "fueling-long-runs", "carb-loading", "marathon-training-nutrition", "what-to-eat-after-a-run"],
    faq: [
      { q: "Does Point & Eat connect to my running watch?", a: "Point & Eat can read activity from Apple Health or Garmin, and use it to adjust the day's calorie target." },
      { q: "How many calories does running burn?", a: "A rough rule of thumb is around 100 calories per mile, more for heavier runners and less for lighter ones. Your watch gives an estimate too." },
      { q: "Should I lose weight while marathon training?", a: "It's hard to do both well. Many runners focus on fueling the training and work on weight at another time. A sports dietitian can help you plan." },
    ],
  },
  {
    slug: "beginners",
    name: "Beginners",
    short: "Never counted a calorie? Start here. No math, no jargon.",
    metaTitle: "Easiest calorie counter for beginners: just point and snap",
    description: "New to calorie counting? Snap a photo of your meal and Point & Eat estimates calories and macros. No database searching, no food scale required.",
    eyebrow: "For beginners",
    title: "The easiest way to start counting calories.",
    lead: "You don't need a food scale, a spreadsheet or a nutrition degree. Point your camera at what you're eating and Point & Eat estimates the calories, protein, carbs and fat. Learn as you go.",
    image: "/brand/photos/blog/counting-basics.jpg",
    imageAlt: "A plate of food beside a phone, ready to log a meal",
    problem: {
      title: "Starting is the hardest part.",
      body: "Most first attempts at counting calories end in a week. Searching for \"chicken\" and getting 400 results, guessing portion sizes and logging a home-cooked meal ingredient by ingredient is a lot to ask of a beginner.",
    },
    how: [
      { title: "No searching", body: "Take a photo. Point & Eat names the foods and estimates the portions for you.", href: "/features/photo-scan" },
      { title: "Learn what's in your food", body: "Seeing calories and macros per item quickly teaches you which foods are filling and which ones add up fast.", href: "/how-it-works" },
      { title: "Your targets, set for you", body: "Answer a few questions and get a starting calorie and macro target. Change it any time.", href: "/features/goals" },
      { title: "Or just say it", body: "\"A turkey sandwich and an apple.\" That's a complete log entry.", href: "/features/voice" },
    ],
    playbook: {
      title: "Your first two weeks of tracking",
      intro: "Aim for progress, not perfection.",
      steps: [
        { title: "Week one: just log", body: "Don't change what you eat yet. Log as much as you can and look at the totals at the end of each day." },
        { title: "Notice the surprises", body: "Most people find one or two things that are much higher in calories than expected: drinks, dressings and snacks are common." },
        { title: "Get a target", body: "Use the calculator to estimate your maintenance calories and a target for your goal." },
        { title: "Week two: one change", body: "Pick one swap or habit, like adding protein to breakfast, and keep logging." },
        { title: "Be kind about misses", body: "A missed day doesn't erase anything. Pick it back up at the next meal." },
      ],
    },
    tool: { href: "/calorie-calculator", label: "Calorie calculator", body: "Find your starting calorie and macro targets in ten seconds." },
    posts: ["calorie-counting-for-beginners", "what-are-macros", "what-is-tdee", "portion-sizes-without-a-scale", "how-to-read-a-nutrition-label", "how-to-stay-consistent-tracking-food"],
    faq: [
      { q: "Do I need a food scale?", a: "No. Photo estimates and hand-portion guides get you started. A scale can help later for foods you eat often, but it's optional." },
      { q: "What are macros?", a: "Protein, carbohydrates and fat, the three nutrients that supply your calories. Our beginner guide explains them in plain language." },
      { q: "Is it free to try?", a: "Yes. You get 50 free scans with no payment needed." },
    ],
  },
  {
    slug: "busy-people",
    name: "Busy people",
    short: "Track food in the seconds you actually have.",
    metaTitle: "Fastest way to track calories: log meals in seconds",
    description: "No time to log food? Point & Eat is built for busy people: snap a photo, scan a label or say what you ate, and the calories and macros are estimated in seconds.",
    eyebrow: "For busy people",
    title: "Food tracking for people with no time.",
    lead: "Between work, kids and everything else, a ten-minute food diary isn't happening. Point & Eat logs a meal in about the time it takes to take a photo.",
    image: "/brand/photos/site/feature-voice.jpg",
    imageAlt: "A person speaking into their phone at a kitchen counter",
    problem: {
      title: "You don't have a willpower problem. You have a time problem.",
      body: "Traditional food logging asks for a few minutes per meal, several times a day. That's the first thing to go when life gets busy, which is exactly when eating tends to drift.",
    },
    how: [
      { title: "One photo per meal", body: "Snap it before you eat. Review later if you need to.", href: "/features/photo-scan" },
      { title: "Voice on the go", body: "Ate in the car? Say \"a grilled chicken sandwich and a medium fries\" when you park.", href: "/features/voice" },
      { title: "One-tap repeats", body: "Same breakfast every day? Log it again with a tap.", href: "/features/label-scan" },
      { title: "Chain restaurants built in", body: "Pick your order from 25 popular chains instead of guessing.", href: "/features/restaurants" },
    ],
    playbook: {
      title: "Tracking that fits a busy week",
      intro: "Simple systems beat perfect ones.",
      steps: [
        { title: "Photo first, details later", body: "Take the photo when the food arrives. Adjust portions after, when you have a minute." },
        { title: "Automate your defaults", body: "Most people rotate a handful of breakfasts and lunches. Log them once, then repeat." },
        { title: "Plan one meal ahead", body: "Logging dinner in the afternoon makes it easier to decide on an evening snack." },
        { title: "Batch cook once", body: "A pot of chili or a tray of chicken and rice can be logged once per portion all week." },
        { title: "Accept good enough", body: "Logging 80% of meals reasonably well beats logging 100% for three days and quitting." },
      ],
    },
    tool: { href: "/calorie-calculator", label: "Calorie calculator", body: "Get your targets in ten seconds, no account needed." },
    posts: ["how-to-stay-consistent-tracking-food", "meal-prep-for-easy-tracking", "how-to-log-meals-with-photos", "healthy-fast-food-orders", "how-to-track-calories-eating-out"],
    faq: [
      { q: "How long does it take to log a meal?", a: "Usually a few seconds to take the photo and a few more to review the estimate. Repeat meals take a single tap." },
      { q: "Can I log a meal later?", a: "Yes. Pick the day and meal, then photograph, describe or select it." },
      { q: "Does it work for takeout?", a: "Yes. Snap the food, describe it, or pick it from one of the 50+ chains with published nutrition." },
    ],
  },
  {
    slug: "high-protein",
    name: "High protein",
    short: "Know your protein at every meal, and how much is left today.",
    metaTitle: "Protein tracker app: hit your protein goal every day",
    description: "Track protein without weighing everything. Point & Eat estimates protein from a photo of your meal and shows how much is left for the day.",
    eyebrow: "For high-protein eating",
    title: "Hit your protein goal, every day.",
    lead: "Whether you're losing fat, building muscle or just want meals that keep you full, protein is the number most people care about. Point & Eat shows it for every meal, with what's left for the day.",
    image: "/brand/photos/breakfast.jpg",
    imageAlt: "A breakfast spread with eggs, yogurt and fruit",
    problem: {
      title: "Protein is easy to overestimate.",
      body: "A chicken salad feels high-protein. A bowl of pasta with a bit of meat feels like it might be. Without numbers, most people land well short of the target they think they're hitting.",
    },
    how: [
      { title: "Protein per item", body: "Every food on your plate shows its own protein estimate, so you can see which foods carry the meal.", href: "/features/photo-scan" },
      { title: "What's left today", body: "Know you need 45 more grams before dinner, and plan accordingly.", href: "/features/goals" },
      { title: "Shakes and bars from the label", body: "Scan the label and log the exact printed protein.", href: "/features/label-scan" },
      { title: "Ask your log", body: "\"Which of my breakfasts has the most protein?\" The coach answers from your own history.", href: "/features/progress" },
    ],
    playbook: {
      title: "How to eat more protein, simply",
      intro: "Small habits add up faster than a single huge protein meal.",
      steps: [
        { title: "Know your number", body: "The RDA is 0.8 g per kg, a baseline. Active people often aim for about 1.2 to 2.0 g per kg." },
        { title: "Anchor every meal", body: "Start each meal with a protein source: eggs, Greek yogurt, chicken, fish, tofu, beans, cottage cheese." },
        { title: "Upgrade your snacks", body: "Swap one snack for something like jerky, edamame, a protein yogurt or a cheese stick." },
        { title: "Fix breakfast first", body: "Breakfast is often the lowest-protein meal. Fixing it is the easiest win." },
        { title: "Track for a week", body: "Most people find a 30 to 50 gram gap they didn't know about." },
      ],
    },
    tool: { href: "/tools/protein-calculator", label: "Protein calculator", body: "Turn the guidelines into a daily range in grams for your weight and goal." },
    posts: ["how-much-protein-do-you-need", "how-to-hit-your-protein-goal", "high-protein-breakfast-ideas", "high-protein-snacks", "protein-in-common-foods", "vegetarian-protein-sources"],
    faq: [
      { q: "How much protein should I eat?", a: "The RDA for adults is 0.8 g per kg of body weight. Active people and those trying to build muscle often aim higher. Our protein calculator gives a range." },
      { q: "Does Point & Eat track protein from a photo?", a: "Yes, it estimates protein, carbs, fat and calories for each food it identifies. For packaged food, the label scan uses the printed numbers." },
      { q: "Is a high-protein diet right for everyone?", a: "Not necessarily. People with kidney disease or other conditions may need different amounts. Check with your doctor." },
    ],
  },
  {
    slug: "maintenance",
    name: "Maintain",
    short: "Keep the results you worked for, with a lighter-touch way to track.",
    metaTitle: "Maintain your weight after a diet: easy food tracking",
    description: "Keeping weight off is its own skill. Point & Eat makes light-touch tracking easy, so you can stay near your maintenance calories without obsessing over every meal.",
    eyebrow: "For maintenance",
    title: "You reached your goal. Now keep it.",
    lead: "Maintenance is where most diets quietly unravel. A light, fast check-in on what you eat helps you notice drift early, while it's still easy to correct.",
    image: "/brand/photos/site/plate.jpg",
    imageAlt: "A plated home-cooked meal",
    problem: {
      title: "Weight creeps back slowly, then all at once.",
      body: "After a diet, eating tends to drift upward a little at a time. Without any feedback, a few hundred extra calories a day can go unnoticed for months.",
    },
    how: [
      { title: "A maintenance target", body: "Switch your goal to maintain and Point & Eat recalculates calories and macros.", href: "/features/goals" },
      { title: "Lighter-touch logging", body: "Snap the main meals, skip the stress. Even partial tracking can show the trend.", href: "/features/photo-scan" },
      { title: "Weight trend line", body: "Spot a slow upward trend weeks before it becomes a problem.", href: "/features/progress" },
      { title: "Restore old targets", body: "Change your targets and want the old ones back? Restore a recent version in a tap.", href: "/features/goals" },
    ],
    playbook: {
      title: "How to maintain weight long term",
      intro: "Patterns commonly seen in people who keep weight off.",
      steps: [
        { title: "Raise calories gradually", body: "After a deficit, step back up toward maintenance over a few weeks." },
        { title: "Set a range, not a number", body: "A 2 to 4 pound window gives you room for normal water-weight swings." },
        { title: "Keep a few habits", body: "Protein at most meals, regular activity and a weekly weigh-in average are easy to keep." },
        { title: "Track in seasons", body: "Many people track a week a month, or after holidays, rather than every day forever." },
        { title: "Act early", body: "If your average drifts above your range, a couple of weeks of closer tracking usually brings it back." },
      ],
    },
    tool: { href: "/tools/tdee-calculator", label: "TDEE calculator", body: "Estimate your maintenance calories." },
    posts: ["how-to-keep-weight-off", "why-weight-fluctuates-daily", "weekend-overeating", "what-is-tdee", "does-calorie-counting-work"],
    faq: [
      { q: "How do I find my maintenance calories?", a: "Start with an estimate from a TDEE calculator, then watch your weight trend for two to three weeks and adjust." },
      { q: "Do I have to track forever?", a: "No. Many people track periodically, or just log meals they're unsure about." },
      { q: "Why did my weight jump after I stopped dieting?", a: "More food usually means more water and glycogen in your body. A small jump is normal and isn't fat gain." },
    ],
  },
  {
    slug: "healthy-eating",
    name: "Eat healthier",
    short: "Understand what's on your plate, without dieting.",
    metaTitle: "Healthy eating app: understand what's on your plate",
    description: "Not trying to lose weight, just want to eat better? Point & Eat shows calories, protein, carbs, fat, fiber and more from a photo, so you can learn what's in your food.",
    eyebrow: "For eating healthier",
    title: "Eat better without dieting.",
    lead: "You don't need a weight goal to want to understand your food. Point & Eat shows what's in your meals, how your week adds up, and where small changes could make a difference.",
    image: "/brand/photos/site/smoothie-bowl.jpg",
    imageAlt: "A smoothie bowl topped with fresh fruit and granola",
    problem: {
      title: "Healthy eating advice is everywhere. Your own data isn't.",
      body: "Most people have a rough idea of what healthy eating looks like. What's missing is knowing how your actual week compares, like how much fiber you really get or how many meals include vegetables.",
    },
    how: [
      { title: "Beyond calories", body: "See protein, carbs, fat, fiber, sugar and sodium where available, not just one number.", href: "/features/label-scan" },
      { title: "Patterns over time", body: "Weekly averages show your typical day, not your best or worst one.", href: "/features/progress" },
      { title: "Questions answered", body: "Ask the coach things like \"where is most of my sodium coming from?\"", href: "/features/progress" },
      { title: "No judgement", body: "No good and bad foods. Just information you can use however you like.", href: "/how-it-works" },
    ],
    playbook: {
      title: "Simple, evidence-based healthy eating",
      intro: "Drawn from widely shared guidance such as the Dietary Guidelines for Americans.",
      steps: [
        { title: "Half your plate as produce", body: "Vegetables and fruit at most meals add fiber, vitamins and volume." },
        { title: "Get enough fiber", body: "Many adults fall short. About 14 g per 1,000 calories is a common guideline." },
        { title: "Choose mostly whole grains", body: "Swap some refined grains for oats, brown rice and whole-wheat bread." },
        { title: "Watch drinks and sauces", body: "Added sugar and extra calories often hide in drinks, dressings and condiments." },
        { title: "Make it repeatable", body: "A few healthy default meals you enjoy beat a perfect plan you can't keep." },
      ],
    },
    tool: { href: "/calorie-calculator", label: "Calorie calculator", body: "See roughly how much energy your body needs." },
    posts: ["high-fiber-foods", "healthy-eating-on-a-budget", "hidden-calories", "how-to-read-a-nutrition-label", "filling-snacks-under-200-calories"],
    faq: [
      { q: "Do I need a calorie goal to use Point & Eat?", a: "No. You can use it simply to see what's in your meals, and set or ignore targets as you like." },
      { q: "Does Point & Eat track fiber and sodium?", a: "Label scans read fiber, sugar and sodium from the package. Photo estimates focus on calories and macros." },
      { q: "Is this a diet app?", a: "It's a tracking tool. It shows estimates of what you eat; what you do with that is up to you." },
    ],
  },
];

export const getGoal = (slug: string) => GOALS.find((g) => g.slug === slug) ?? null;

/** Real app visuals per goal: a hero (a person using the app, or phones) and three screens. */
export const GOAL_MEDIA: Record<string, { hero: { people: { src: string; alt: string } } | { phones: Shot[] }; trio: [Shot, Shot, Shot]; trioTitle: string }> = {
  "weight-loss": { hero: { people: PEOPLE.weightLoss }, trio: [SCREEN.detail, RECORDING.snap, SCREEN.weight], trioTitle: "Meals logged in seconds, and the trend that matters." },
  "muscle-gain": { hero: { people: PEOPLE.gymProtein }, trio: [SCREEN.progress, RECORDING.snap, SCREEN.coach], trioTitle: "Protein left today, and a coach that checks your week." },
  bulking: { hero: { people: PEOPLE.scan }, trio: [SCREEN.plan, RECORDING.restaurant, SCREEN.progress], trioTitle: "A surplus you set, big meals logged fast, the average you hit." },
  cutting: { hero: { people: PEOPLE.gymGoals }, trio: [SCREEN.detail, RECORDING.progress, SCREEN.weight], trioTitle: "Catch the hidden calories. Watch the trend, not the scale." },
  runners: { hero: { people: PEOPLE.runner }, trio: [SCREEN.homeScrolled, RECORDING.progress, SCREEN.coach], trioTitle: "Training-day plans, weekly averages and a coach that checks your fuel." },
  beginners: { hero: { people: PEOPLE.family }, trio: [SCREEN.goal, RECORDING.snap, SCREEN.plan], trioTitle: "Pick a goal, get a plan, snap your first meal." },
  "busy-people": { hero: { phones: [RECORDING.snap, SCREEN.favorites] }, trio: [RECORDING.describe, SCREEN.favorites, RECORDING.restaurant], trioTitle: "Say it, repeat it, or pick it from the menu." },
  "high-protein": { hero: { people: PEOPLE.breakfast }, trio: [SCREEN.home, SCREEN.coach, SCREEN.labelResult], trioTitle: "Protein for every meal, and how much is left." },
  maintenance: { hero: { phones: [SCREEN.weight, SCREEN.goals] }, trio: [SCREEN.home, RECORDING.progress, SCREEN.reminders], trioTitle: "A light-touch check-in that spots drift early." },
  "healthy-eating": { hero: { phones: [SCREEN.detail, SCREEN.labelResult] }, trio: [SCREEN.describe, RECORDING.home, SCREEN.progress], trioTitle: "See what's in your meals, and how your week adds up." },
};
