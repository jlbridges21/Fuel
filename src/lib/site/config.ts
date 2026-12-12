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

export const NAV = [
  { href: "/features", label: "Features" },
  { href: "/how-it-works", label: "How it works" },
  { href: "/pricing", label: "Pricing" },
  { href: "/restaurants", label: "Restaurants" },
  { href: "/blog", label: "Blog" },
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
      { href: "/pricing", label: "Pricing" },
      { href: "/download", label: "Download" },
    ],
  },
  {
    title: "Learn",
    links: [
      { href: "/blog", label: "Blog" },
      { href: "/calorie-calculator", label: "Calorie calculator" },
      { href: "/restaurants", label: "Restaurant calories" },
      { href: "/how-it-works", label: "How it works" },
      { href: "/faq", label: "FAQ" },
    ],
  },
  {
    title: "Company",
    links: [
      { href: "/about", label: "About" },
      { href: "/support", label: "Support" },
      { href: "/delete-my-data", label: "Delete my data" },
    ],
  },
  {
    title: "Legal",
    links: [
      { href: "/privacy", label: "Privacy Policy" },
      { href: "/consumer-health-data-privacy", label: "Consumer Health Data Privacy Policy" },
      { href: "/terms", label: "Terms of Service" },
      { href: "/subscription-terms", label: "Subscription & referral terms" },
      { href: "/disclaimer", label: "Health disclaimer" },
    ],
  },
];
