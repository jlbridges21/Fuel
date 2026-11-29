import { TZDate } from "@date-fns/tz";
import { format } from "date-fns";

export const FUEL_NOTIFICATION_KINDS = ["breakfast", "lunch", "dinner", "water", "weigh_in", "weekly_summary"] as const;
export const RUN_NOTIFICATION_KINDS = ["run_workout", "run_long", "run_strength", "run_weekly", "run_race", "run_adjustment", "run_checkin"] as const;
export const NOTIFICATION_KINDS = [...FUEL_NOTIFICATION_KINDS, ...RUN_NOTIFICATION_KINDS] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export const NOTIFICATION_DEFAULTS: Record<NotificationKind, { time: string; days: number[]; label: string }> = {
  breakfast: { time: "08:30", days: [0, 1, 2, 3, 4, 5, 6], label: "Breakfast reminder" },
  lunch: { time: "12:30", days: [0, 1, 2, 3, 4, 5, 6], label: "Lunch reminder" },
  dinner: { time: "18:30", days: [0, 1, 2, 3, 4, 5, 6], label: "Dinner reminder" },
  water: { time: "15:00", days: [0, 1, 2, 3, 4, 5, 6], label: "Water reminder" },
  weigh_in: { time: "07:30", days: [1], label: "Weigh-in reminder" },
  weekly_summary: { time: "09:00", days: [1], label: "Weekly summary" },
  run_workout: { time: "07:00", days: [0, 1, 2, 3, 4, 5, 6], label: "Today's workout" },
  run_long: { time: "19:00", days: [0, 1, 2, 3, 4, 5, 6], label: "Long run tomorrow" },
  run_strength: { time: "17:00", days: [0, 1, 2, 3, 4, 5, 6], label: "Strength session" },
  run_weekly: { time: "09:00", days: [1], label: "Weekly training review" },
  run_race: { time: "08:00", days: [0, 1, 2, 3, 4, 5, 6], label: "Race-week countdown" },
  run_adjustment: { time: "12:00", days: [0, 1, 2, 3, 4, 5, 6], label: "Plan changes to review" },
  run_checkin: { time: "18:00", days: [0, 1, 2, 3, 4, 5, 6], label: "Missed-workout check-in & returns" },
};

/** Lock-screen safe: no nutrition data in notification text. */
export const NOTIFICATION_TEXT: Record<NotificationKind, { title: string; body: string; url: string }> = {
  breakfast: { title: "Fuel", body: "Time to log breakfast.", url: "/?log=1" },
  lunch: { title: "Fuel", body: "Don't forget to log lunch.", url: "/?log=1" },
  dinner: { title: "Fuel", body: "Log dinner when you're ready.", url: "/?log=1" },
  water: { title: "Fuel", body: "Quick check-in: have some water?", url: "/" },
  weigh_in: { title: "Fuel", body: "Weigh-in day. Log your weight.", url: "/progress?weigh=1" },
  weekly_summary: { title: "Fuel", body: "Your weekly recap is ready.", url: "/progress" },
  run_workout: { title: "Fuel Run", body: "Your workout for today is ready.", url: "/run" },
  run_long: { title: "Fuel Run", body: "Long run tomorrow — plan your fuel and get some rest.", url: "/run/plan" },
  run_strength: { title: "Fuel Run", body: "Strength session on the plan today.", url: "/run" },
  run_weekly: { title: "Fuel Run", body: "Your weekly training review is ready.", url: "/run/progress?review=1" },
  run_race: { title: "Fuel Run", body: "Race week! Check your prep and checklist.", url: "/run/races" },
  run_adjustment: { title: "Fuel Run", body: "A suggested plan change is waiting for your review.", url: "/run" },
  run_checkin: { title: "Fuel Run", body: "Quick check-in: log a run or let Fuel Run adjust your week.", url: "/run" },
};

export interface PrefRow {
  user_id: string;
  kind: NotificationKind;
  enabled: boolean;
  time_local: string; // HH:MM[:SS]
  days: number[];
}

/**
 * Is a reminder due? True when the user's local time is within
 * [scheduled, scheduled + windowMinutes) on an enabled weekday.
 * Returns an occurrence key (local date) used to prevent duplicate sends.
 * DST-safe because it compares wall-clock time in the user's zone.
 */
export function dueOccurrence(pref: PrefRow, timeZone: string, now: Date, windowMinutes = 15): string | null {
  if (!pref.enabled) return null;
  const local = new TZDate(now, timeZone);
  if (!pref.days.includes(local.getDay())) return null;
  const [h, m] = pref.time_local.split(":").map(Number);
  const nowMin = local.getHours() * 60 + local.getMinutes();
  const schedMin = h * 60 + m;
  if (nowMin < schedMin || nowMin >= schedMin + windowMinutes) return null;
  return format(local, "yyyy-MM-dd");
}
