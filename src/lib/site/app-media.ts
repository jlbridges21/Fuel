/**
 * Real app captures (brandkit/app-captures, exported by
 * scripts/export-app-captures.mjs) and lifestyle photos of people using the
 * app. App screens and recordings always render inside the Phone mockup.
 * Every number on these screens is the app's own estimate; don't edit them.
 */
export interface Shot {
  src: string;
  video?: string;
  alt: string;
}

const s = (name: string, alt: string): Shot => ({ src: `/brand/app/${name}.webp`, alt });
const r = (name: string, alt: string): Shot => ({ src: `/brand/app/${name}.webp`, video: `/brand/app/${name}.mp4`, alt });

export const SCREEN = {
  signup: s("01-signup", "Point & Eat sign-up screen offering a free trial"),
  goal: s("02-onboarding-2-goal", "Choosing a goal during Point & Eat setup: lose weight, maintain, gain muscle and more"),
  plan: s("02-onboarding-6-plan", "Point & Eat's suggested daily plan with calorie, protein, carb and fat targets"),
  home: s("03-home-top", "Point & Eat home screen showing calories remaining and protein, carbs and fat left for the day"),
  homeScrolled: s("04-home-scrolled", "Point & Eat home screen with today's food, activity plan and water"),
  camera: s("06-camera", "The Point & Eat camera framing a burrito bowl"),
  analyzing: s("07-analyzing", "Point & Eat analyzing a photo of a meal"),
  result: s("08-photo-result", "A logged chicken burrito bowl with estimated calories, protein, carbs and fat"),
  detail: s("09-meal-detail", "Itemized ingredients of a logged meal, each marked as a USDA reference or an AI estimate"),
  labelCamera: s("10-label-camera", "Scanning a Nutrition Facts label with Point & Eat"),
  labelResult: s("10-label-result", "A packaged food logged from its nutrition label, with the serving size adjustable"),
  describe: s("11-describe-result", "A breakfast logged from a typed description: eggs, buttered toast and a latte"),
  restaurants: s("12-restaurants-chains", "Point & Eat's list of restaurant chains with published nutrition"),
  restaurantItems: s("12-restaurants-items", "Chipotle menu items with calories and macros in Point & Eat"),
  favorites: s("13-favorites-list", "Saved favorite meals, ready to log again in one tap"),
  progress: s("14-progress-calories", "Point & Eat progress screen with daily calories and average protein"),
  weight: s("15-progress-weight", "Point & Eat weight progress with a smoothed trend line"),
  coach: s("16-coach", "The Point & Eat coach answering a question about protein this week"),
  goals: s("17-goals", "Goals and targets screen with daily calories and macros"),
  reminders: s("18-reminders", "Meal and water reminder settings"),
} satisfies Record<string, Shot>;

export const RECORDING = {
  snap: r("A-snap-to-log", "Screen recording: scanning a burrito bowl, reviewing the estimate and logging it"),
  describe: r("B-describe-meal", "Screen recording: typing a meal description and getting calories and macros"),
  restaurant: r("C-restaurant-pick", "Screen recording: picking a Chipotle item and logging it"),
  home: r("D-home-tour", "Screen recording: scrolling the Point & Eat home screen"),
  progress: r("E-progress-tour", "Screen recording: browsing calorie and weight progress"),
} satisfies Record<string, Shot>;

/** Lifestyle photos with real app screens composited onto the phone. */
export const PEOPLE = {
  scan: { src: "/brand/people/scan-burrito.webp", alt: "A hand holding a phone above a burrito bowl, showing the meal logged in Point & Eat" },
  breakfast: { src: "/brand/people/breakfast.webp", alt: "A phone over avocado toast and berries, showing a breakfast logged in Point & Eat" },
  weightLoss: { src: "/brand/people/weight-loss.webp", alt: "A woman at lunch checking her weight trend in Point & Eat" },
  gymProtein: { src: "/brand/people/gym-protein.webp", alt: "A man at the gym holding a meal-prep box and showing his protein average in Point & Eat" },
  gymGoals: { src: "/brand/people/gym-goals.webp", alt: "A man at the gym showing his calorie and macro targets in Point & Eat" },
  runner: { src: "/brand/people/runner.webp", alt: "A runner after a run asking the Point & Eat coach about her protein" },
  family: { src: "/brand/people/family.webp", alt: "A father showing the Point & Eat home screen while his son eats dinner" },
} satisfies Record<string, { src: string; alt: string }>;

/** A short clip of someone scanning a meal; the phone screen is the real app recording. */
export const SCAN_VIDEO = { src: "/brand/people/scan-video.webp", video: "/brand/people/scan-video.mp4", alt: "Video: a hand scans a burrito bowl with Point & Eat and the meal is logged" };
