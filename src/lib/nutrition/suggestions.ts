/**
 * One-tap repeat suggestions for Home ("Your usual breakfast", "Same as
 * Tuesday's lunch"). Pure and deterministic: only meals the person has
 * actually logged, only for the meal that fits the current time of day, and
 * nothing once that meal is already logged today.
 */
import type { MealType } from "./types";

export interface HistoryEntry {
  id: string;
  name: string;
  meal_type: MealType;
  local_date: string;
  calories: number | null;
}

export interface Suggestion {
  key: string;
  kind: "usual" | "same_as";
  /** e.g. "Your usual breakfast", "Same as Tuesday's lunch". */
  label: string;
  /** What gets logged, e.g. "Oatmeal with berries + Latte". */
  detail: string;
  calories: number | null;
  mealType: MealType;
  /** Entries to copy, in order. */
  entryIds: string[];
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MEAL_WORD: Record<MealType, string> = { breakfast: "breakfast", lunch: "lunch", dinner: "dinner", snack: "snack" };

/**
 * Which meal to suggest at this local hour. Between meals (mid-afternoon, late
 * evening) it's a snack; breakfast is never suggested after 11, dinner never
 * before 4 pm.
 */
export function mealSlotForHour(hour: number): MealType {
  if (hour >= 4 && hour < 11) return "breakfast";
  if (hour >= 11 && hour < 15) return "lunch";
  if (hour >= 16 && hour < 22) return "dinner";
  return "snack";
}

export const normalizeMealName = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const weekday = (date: string) => new Date(date + "T12:00:00Z").getUTCDay();
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 86_400_000);
const sum = (xs: Array<number | null>) => (xs.every((x) => x === null) ? null : Math.round(xs.reduce<number>((t, x) => t + (x ?? 0), 0)));

export function suggestRepeats(args: { today: string; hour: number; history: HistoryEntry[]; todayEntries: Array<Pick<HistoryEntry, "name" | "meal_type">>; max?: number }): Suggestion[] {
  const slot = mealSlotForHour(args.hour);
  const word = MEAL_WORD[slot];
  const loggedToday = new Set(args.todayEntries.filter((e) => e.meal_type === slot).map((e) => normalizeMealName(e.name)));
  // A main meal that's already logged today gets no suggestions; snacks can repeat.
  if (slot !== "snack" && loggedToday.size > 0) return [];

  const past = args.history.filter((e) => e.meal_type === slot && e.local_date < args.today && daysBetween(e.local_date, args.today) <= 42);
  const out: Suggestion[] = [];

  // 1. Usual: the item logged most often for this meal (on 3+ different days in the last 4 weeks).
  const recent = past.filter((e) => daysBetween(e.local_date, args.today) <= 28);
  const byName = new Map<string, HistoryEntry[]>();
  for (const e of recent) {
    const k = normalizeMealName(e.name);
    if (!k || loggedToday.has(k)) continue;
    byName.set(k, [...(byName.get(k) ?? []), e]);
  }
  let usual: HistoryEntry[] | null = null;
  for (const group of byName.values()) {
    const days = new Set(group.map((e) => e.local_date)).size;
    const best = usual ? new Set(usual.map((e) => e.local_date)).size : 0;
    if (days >= 3 && (days > best || (days === best && group[0].local_date > usual![0].local_date))) usual = group;
  }
  if (usual) {
    const latest = [...usual].sort((a, b) => b.local_date.localeCompare(a.local_date))[0];
    out.push({ key: `usual-${latest.id}`, kind: "usual", label: `Your usual ${word}`, detail: latest.name, calories: latest.calories === null ? null : Math.round(latest.calories), mealType: slot, entryIds: [latest.id] });
  }

  // 2. Same as the most recent day with this meal (the whole meal, every item), within the last week.
  const lastDay = past.map((e) => e.local_date).sort().pop();
  if (lastDay && daysBetween(lastDay, args.today) <= 7) {
    const meal = past.filter((e) => e.local_date === lastDay && !loggedToday.has(normalizeMealName(e.name)));
    const isJustUsual = usual && meal.length === 1 && normalizeMealName(meal[0].name) === normalizeMealName(usual[0].name);
    if (meal.length && meal.length <= 6 && !isJustUsual) {
      const when = daysBetween(lastDay, args.today) === 1 ? "yesterday's" : `${WEEKDAYS[weekday(lastDay)]}'s`;
      out.push({
        key: `same-${lastDay}-${slot}`,
        kind: "same_as",
        label: `Same as ${when} ${word}`,
        detail: meal.map((e) => e.name).join(" + "),
        calories: sum(meal.map((e) => e.calories)),
        mealType: slot,
        entryIds: meal.map((e) => e.id),
      });
    }
  }
  return out.slice(0, args.max ?? 2);
}
