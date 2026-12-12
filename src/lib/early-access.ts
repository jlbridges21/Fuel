import { z } from "zod";

/** Shared between the public form (pointandeat.com/download) and the API. */
export const AGE_RANGES = ["18-24", "25-34", "35-44", "45-54", "55-64", "65+"] as const;

export const GOALS = [
  { value: "lose", label: "Lose weight" },
  { value: "maintain", label: "Maintain my weight" },
  { value: "build", label: "Build muscle" },
  { value: "health", label: "Eat healthier" },
  { value: "performance", label: "Fuel my training" },
  { value: "curious", label: "Just curious what I eat" },
] as const;

export const PLATFORMS = [
  { value: "iphone", label: "iPhone" },
  { value: "android", label: "Android" },
  { value: "both", label: "Both" },
] as const;

export const TRACKING_NOW = [
  { value: "app", label: "I use a tracking app" },
  { value: "notes", label: "Notes or a spreadsheet" },
  { value: "tried_quit", label: "I tried, then stopped" },
  { value: "never", label: "I've never tracked" },
] as const;

export const earlyAccessSchema = z.object({
  first_name: z.string().trim().min(1, "Add your first name").max(60),
  email: z.string().trim().toLowerCase().email("Enter a valid email").max(200),
  age_range: z.enum(AGE_RANGES),
  goal: z.enum(GOALS.map((g) => g.value) as [string, ...string[]]),
  platform: z.enum(PLATFORMS.map((g) => g.value) as [string, ...string[]]),
  tracking_now: z.enum(TRACKING_NOW.map((g) => g.value) as [string, ...string[]]).optional(),
  heard_from: z.string().trim().max(80).optional(),
  wish: z.string().trim().max(500).optional(),
  marketing_opt_in: z.boolean().default(false),
  age_confirmed: z.literal(true, { message: "Point & Eat is for adults 18 and older" }),
  source: z.string().max(200).optional(),
  /** Honeypot: real people never fill this hidden field. */
  website: z.string().max(0).optional(),
});
export type EarlyAccessInput = z.input<typeof earlyAccessSchema>;

export const labelFor = (list: ReadonlyArray<{ value: string; label: string }>, v: string | null | undefined) => list.find((x) => x.value === v)?.label ?? v ?? "";
