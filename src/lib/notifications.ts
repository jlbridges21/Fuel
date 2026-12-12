import { TZDate } from "@date-fns/tz";
import { format } from "date-fns";

export const NOTIFICATION_KINDS = ["breakfast", "lunch", "dinner", "water", "weigh_in", "weekly_summary"] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export const NOTIFICATION_DEFAULTS: Record<NotificationKind, { time: string; days: number[]; label: string }> = {
  breakfast: { time: "08:30", days: [0, 1, 2, 3, 4, 5, 6], label: "Breakfast reminder" },
  lunch: { time: "12:30", days: [0, 1, 2, 3, 4, 5, 6], label: "Lunch reminder" },
  dinner: { time: "18:30", days: [0, 1, 2, 3, 4, 5, 6], label: "Dinner reminder" },
  water: { time: "15:00", days: [0, 1, 2, 3, 4, 5, 6], label: "Water reminder" },
  weigh_in: { time: "07:30", days: [1], label: "Weigh-in reminder" },
  weekly_summary: { time: "09:00", days: [1], label: "Weekly summary" },
};

/** Lock-screen safe: no nutrition data in notification text. */
export const NOTIFICATION_TEXT: Record<NotificationKind, { title: string; body: string; url: string }> = {
  breakfast: { title: "Point & Eat", body: "Time to log breakfast.", url: "/?log=1" },
  lunch: { title: "Point & Eat", body: "Don't forget to log lunch.", url: "/?log=1" },
  dinner: { title: "Point & Eat", body: "Log dinner when you're ready.", url: "/?log=1" },
  water: { title: "Point & Eat", body: "Quick check-in: have some water?", url: "/" },
  weigh_in: { title: "Point & Eat", body: "Weigh-in day. Log your weight.", url: "/progress?weigh=1" },
  weekly_summary: { title: "Point & Eat", body: "Your weekly recap is ready.", url: "/progress" },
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
