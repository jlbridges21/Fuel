/**
 * Everything on pointandeat.com that the founders may need to change lives here:
 * prices, launch status, links, company details and legal placeholders.
 */

export const SITE_URL = "https://pointandeat.com";
/** Where "Open the app" links go. Set NEXT_PUBLIC_APP_URL to https://app.pointandeat.com once that domain is live. */
export const APP_URL = (process.env.NEXT_PUBLIC_APP_URL ?? "https://app.pointandeat.com").replace(/\/$/, "");

export const BRAND = {
  name: "Point & Eat",
  tagline: "Point. Snap. Eat.",
  description: "Point your camera at a meal and Point & Eat estimates the calories and macros in seconds. Track food without the typing.",
};

/**
 * Launch status drives every download button.
 * - "beta": the iPhone app isn't in the App Store yet; buttons invite people to request early access.
 * - "live": set APP_STORE_URL and buttons link to the App Store.
 */
export const LAUNCH: { status: "beta" | "live"; appStoreUrl: string | null } = {
  status: "beta",
  appStoreUrl: null,
};

/** Chosen plan (pricing options doc, Dec 11 2026). Prices are shown exactly as written here. */
export const PRICING = {
  annual: { price: "$39.99", period: "year", perMonth: "$3.33" },
  monthly: { price: "$6.99", period: "month" },
  freeScans: 50,
  referralScans: 10,
  referral: {
    friendAnnual: "$5 off the first year",
    friendMonthly: "$1 off each of the first 5 months",
    referrerCredit: "$5",
    creditsForFreeYear: 8,
  },
};

/**
 * Company and contact details. Values in [BRACKETS] are not decided yet; the
 * legal pages highlight them and stay marked as drafts until LEGAL.status is "final".
 */
export const COMPANY = {
  legalName: "[COMPANY]",
  state: "Mississippi",
  address: "[ADDRESS]",
  supportEmail: "support@pointandeat.com",
  privacyEmail: "privacy@pointandeat.com",
};

export const LEGAL = {
  /** "draft" shows a review banner and keeps the legal pages out of search engines. */
  status: "draft" as "draft" | "final",
  effectiveDate: "[EFFECTIVE DATE]",
  version: "1.0",
  minimumAge: 18,
  aiVendors: "[AI VENDOR]",
  hosting: "[HOSTING]",
  subscriptionTool: "[SUBSCRIPTION TOOL]",
  analytics: "[ANALYTICS]",
  emailTool: "[EMAIL AND SUPPORT TOOL]",
  dailyScanCap: "[15 to 20]",
  eatingDisorderHelpline: "[current helpline details from the National Alliance for Eating Disorders]",
};

export const DISCLAIMER_SHORT =
  "Calories and nutrients are AI estimates and may be inaccurate. Point & Eat is not medical advice. Talk to a doctor or dietitian about your diet.";

/** Main menu. Items with `children` open as dropdowns on desktop and as groups on mobile. */
export const NAV: Array<{ label: string; href: string; children?: Array<{ href: string; label: string; detail?: string }> }> = [
  {
    label: "Goals",
    href: "/for",
    children: [
      { href: "/for/weight-loss", label: "Lose weight", detail: "A sensible deficit, tracked in seconds" },
      { href: "/for/muscle-gain", label: "Build muscle", detail: "Protein and calories, every meal" },
      { href: "/for/bulking", label: "Bulk", detail: "A lean surplus on purpose" },
      { href: "/for/cutting", label: "Cut", detail: "Lose fat, keep muscle" },
      { href: "/for/runners", label: "Run", detail: "Fuel that moves with your miles" },
      { href: "/for/high-protein", label: "Eat more protein", detail: "Hit your number daily" },
      { href: "/for/beginners", label: "Start tracking", detail: "No math, no jargon" },
      { href: "/for/maintenance", label: "Maintain", detail: "Keep the results" },
    ],
  },
  {
    label: "Features",
    href: "/features",
    children: [
      { href: "/features/photo-scan", label: "Photo scan", detail: "Calories and macros from a picture" },
      { href: "/features/label-scan", label: "Label & barcode scan", detail: "Packaged food from its own numbers" },
      { href: "/features/voice", label: "Voice & text logging", detail: "Say what you ate" },
      { href: "/features/restaurants", label: "Restaurant nutrition", detail: "25 popular US chains" },
      { href: "/features/goals", label: "Personal targets", detail: "Lose, maintain or build" },
      { href: "/features/progress", label: "Progress & coach", detail: "Trends and answers from your log" },
      { href: "/how-it-works", label: "How it works", detail: "Point. Snap. Eat." },
    ],
  },
  {
    label: "Resources",
    href: "/blog",
    children: [
      { href: "/blog", label: "Blog", detail: "Guides to eating for your goal" },
      { href: "/tools", label: "Free calculators", detail: "Calories, TDEE, protein, deficit" },
      { href: "/restaurants", label: "Restaurant calories", detail: "Menus from 25 chains" },
      { href: "/glossary", label: "Nutrition glossary", detail: "Every term, in plain language" },
      { href: "/faq", label: "FAQ", detail: "Questions, answered" },
    ],
  },
  { label: "Pricing", href: "/pricing" },
];

export const FOOTER = [
  {
    title: "Product",
    links: [
      { href: "/features", label: "Features" },
      { href: "/features/photo-scan", label: "Photo scan" },
      { href: "/features/label-scan", label: "Label & barcode scan" },
      { href: "/features/voice", label: "Voice & text logging" },
      { href: "/features/restaurants", label: "Restaurant nutrition" },
      { href: "/how-it-works", label: "How it works" },
      { href: "/pricing", label: "Pricing" },
      { href: "/download", label: "Download" },
    ],
  },
  {
    title: "Goals",
    links: [
      { href: "/for/weight-loss", label: "Weight loss" },
      { href: "/for/muscle-gain", label: "Building muscle" },
      { href: "/for/bulking", label: "Bulking" },
      { href: "/for/cutting", label: "Cutting" },
      { href: "/for/runners", label: "Runners" },
      { href: "/for/high-protein", label: "High protein" },
      { href: "/for/beginners", label: "Beginners" },
      { href: "/for/busy-people", label: "Busy people" },
    ],
  },
  {
    title: "Free tools",
    links: [
      { href: "/calorie-calculator", label: "Calorie calculator" },
      { href: "/tools/tdee-calculator", label: "TDEE calculator" },
      { href: "/tools/calorie-deficit-calculator", label: "Deficit calculator" },
      { href: "/tools/protein-calculator", label: "Protein calculator" },
      { href: "/restaurants", label: "Restaurant calories" },
      { href: "/glossary", label: "Nutrition glossary" },
    ],
  },
  {
    title: "Learn",
    links: [
      { href: "/blog", label: "Blog" },
      { href: "/blog/category/weight-loss", label: "Weight loss guides" },
      { href: "/blog/category/muscle-and-strength", label: "Muscle & strength" },
      { href: "/blog/category/running-and-endurance", label: "Running nutrition" },
      { href: "/blog/category/protein", label: "Protein" },
      { href: "/blog/category/nutrition-basics", label: "Nutrition basics" },
      { href: "/faq", label: "FAQ" },
    ],
  },
  {
    title: "Company",
    links: [
      { href: "/about", label: "About" },
      { href: "/support", label: "Support" },
      { href: "/delete-my-data", label: "Delete my data" },
      { href: "/privacy", label: "Privacy Policy" },
      { href: "/consumer-health-data-privacy", label: "Consumer Health Data" },
      { href: "/terms", label: "Terms of Service" },
      { href: "/subscription-terms", label: "Subscription terms" },
      { href: "/disclaimer", label: "Health disclaimer" },
    ],
  },
];
